import pointsService from '#services/tamagoshi_points_service'
import User from '#models/user'
import db from '@adonisjs/lucid/services/db'
import { INVITE_HEALTH_REWARD } from '#controllers/referrals_controller'
import AuditLog from '#models/audit_log'
import { google } from 'googleapis'
import {
  loginValidator,
  registerValidator,
  updateProfileValidator,
  googleValidator,
  googleEmailValidator,
} from '#validators/auth'
import type { HttpContext } from '@adonisjs/core/http'
import {
  findStoredProfilePicture,
  PROFILE_PICTURE_MAX_BYTES,
  removeProfilePicture,
  saveProfilePicture,
} from '#services/profile_picture_service'
import app from '@adonisjs/core/services/app'
import { readFile } from 'node:fs/promises'
import { createReadStream, existsSync } from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { DateTime } from 'luxon'

const googleClient = new google.auth.OAuth2()

const GOOGLE_PICTURE_MAX_BYTES = PROFILE_PICTURE_MAX_BYTES
const GOOGLE_PICTURE_TIMEOUT_MS = 5000
const GOOGLE_PICTURE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

/**
 * Aceita apenas URLs https dos servidores de imagem do Google. Evita que um
 * valor inesperado no token faça o servidor requisitar hosts arbitrários (SSRF).
 */
function googlePictureUrl(raw?: string | null): URL | null {
  if (!raw) return null
  try {
    const url = new URL(raw)
    if (
      url.protocol !== 'https:' ||
      !/^lh\d+\.googleusercontent\.com$/.test(url.hostname) ||
      url.port ||
      url.username ||
      url.password
    ) {
      return null
    }
    // O token traz a miniatura (sufixo "=s96-c"); pedimos a versão de 400 px, quadrada e
    // recortada, para o avatar ficar nítido. URLs sem esse sufixo não são alteradas.
    url.pathname = url.pathname.replace(/=s\d+(-c)?$/, '=s400-c')
    return url
  } catch {
    return null
  }
}

export default class AuthController {
  /**
   * Registrar novo usuário
   */
  async register(ctx: HttpContext) {
    let data
    try {
      data = await ctx.request.validateUsing(registerValidator)
    } catch {
      return ctx.response.badRequest({ success: false, message: 'Dados de cadastro inválidos' })
    }
    return this.createAccount(ctx, data)
  }

  async google(ctx: HttpContext) {
    const { request, response } = ctx
    const audience = process.env.GOOGLE_WEB_CLIENT_ID?.trim()
    if (!audience) {
      return response
        .status(503)
        .send({ success: false, message: 'Login com Google indisponível.' })
    }
    const { idToken, inviteCode, password } = await request.validateUsing(googleValidator)
    const ticket = await googleClient.verifyIdToken({ idToken, audience }).catch(() => null)
    const profile = ticket?.getPayload()
    if (!profile?.sub || !profile.email || profile.email_verified !== true) {
      return response.unauthorized({
        success: false,
        message: 'Não foi possível validar a conta Google.',
      })
    }
    const picture = profile.picture
    const linked = await User.findBy('googleSub', profile.sub)
    if (linked) return this.startSession(ctx, linked, picture)

    const email = await googleEmailValidator.validate(profile.email)
    const existing = await User.findBy('email', email)
    if (existing) {
      // A coincidência de endereços não comprova acesso à conta local.
      if (existing.googleSub) {
        return response.conflict({
          success: false,
          message: 'Conta já vinculada a outro perfil Google.',
        })
      }
      const owner = password && (await User.verifyCredentials(email, password).catch(() => null))
      if (!owner || owner.id !== existing.id) {
        return response.unauthorized({
          success: false,
          requiresPassword: true,
          message: password
            ? 'Senha incorreta.'
            : 'Digite a senha da conta existente para vincular o Google.',
        })
      }
      const updated = await db
        .from('users')
        .where('id', owner.id)
        .whereNull('google_sub')
        .where('password', owner.password)
        .update({ google_sub: profile.sub, email_verified: true })
      if (!Number(updated))
        return response.conflict({ success: false, message: 'Tente entrar novamente.' })
      return this.startSession(ctx, owner, picture)
    }
    return this.createAccount(ctx, {
      name: profile.name?.trim().slice(0, 100) || 'Leitor',
      email,
      password: randomBytes(32).toString('hex'),
      googleSub: profile.sub,
      googlePicture: picture,
      inviteCode,
    })
  }

  private async createAccount(
    ctx: HttpContext,
    data: {
      name: string
      email: string
      password: string
      inviteCode?: string
      googleSub?: string
      googlePicture?: string | null
    }
  ) {
    const { request, response } = ctx
    const duplicate = { success: false, message: 'E-mail já cadastrado. Entre na sua conta.' }
    try {
      const invitation = data.inviteCode
        ? await db
            .from('invite_codes')
            .join('users', 'users.id', 'invite_codes.user_id')
            .where('invite_codes.code', data.inviteCode.toUpperCase())
            .select('invite_codes.user_id')
            .first()
        : null
      if (data.inviteCode && !invitation) {
        return response.badRequest({
          success: false,
          message: 'Código de convite inválido. Confira o código ou cadastre-se sem ele.',
        })
      }
      const existingUser = await User.findBy('email', data.email)
      if (existingUser) {
        return response.conflict(duplicate)
      }

      const user = await db.transaction(async (trx) => {
        const created = await User.create(
          {
            fullName: data.name,
            email: data.email,
            password: data.password,
            emailVerified: Boolean(data.googleSub),
            googleSub: data.googleSub ?? null,
          },
          { client: trx }
        )
        await pointsService.ensureProfile(created.id, trx)
        if (invitation && invitation.user_id !== created.id) {
          await trx.table('user_referrals').insert({
            referrer_id: invitation.user_id,
            referred_user_id: created.id,
            reward_points: INVITE_HEALTH_REWARD,
            created_at: DateTime.now().toSQL({ includeOffset: false }),
          })
        }
        return created
      })

      await AuditLog.create({
        userId: user.id,
        action: 'auth.register',
        entityType: 'user',
        entityId: user.id,
        details: { email: user.email, name: user.fullName },
        ipAddress: request.ip(),
        userAgent: request.header('user-agent') || null,
      })

      return await this.startSession(ctx, user, data.googlePicture)
    } catch (error) {
      const errorCode = error.code || error.cause?.code
      if (errorCode === 'ER_DUP_ENTRY' || errorCode === 'E_UNIQUE_VIOLATION') {
        return response.conflict(duplicate)
      }
      console.error('Erro ao cadastrar usuário:', error)
      return response.internalServerError({ success: false, message: 'Erro ao processar cadastro' })
    }
  }

  private async rewardInvite(user: User) {
    await db.transaction(async (trx) => {
      const referral = await trx
        .from('user_referrals')
        .where('referred_user_id', user.id)
        .whereNull('rewarded_at')
        .forUpdate()
        .first()
      if (referral) {
        await trx
          .from('user_referrals')
          .where('id', referral.id)
          .whereNull('rewarded_at')
          .update({ rewarded_at: DateTime.now().toSQL({ includeOffset: false }) })
        await pointsService.award(referral.referrer_id, 'invite', DateTime.utc(), referral.id, trx)
      }
    })
  }

  /**
   * Fazer login
   */
  async login(ctx: HttpContext) {
    const { request, response } = ctx
    try {
      const { email, password } = await request.validateUsing(loginValidator)

      // Verificar credenciais
      let user: User
      try {
        user = await User.verifyCredentials(email, password)
      } catch (error) {
        const existing = await User.findBy('email', email)
        await AuditLog.create({
          userId: existing ? existing.id : null,
          action: 'auth.login_failed',
          entityType: 'user',
          entityId: existing ? existing.id : null,
          details: { email },
          ipAddress: request.ip(),
          userAgent: request.header('user-agent') || null,
        }).catch(() => {})

        return response.unauthorized({
          success: false,
          message: 'Email ou senha incorretos',
        })
      }

      return this.startSession(ctx, user)
    } catch {
      return response.unauthorized({ success: false, message: 'Email ou senha incorretos' })
    }
  }

  /**
   * Baixa a foto da conta Google e a define como foto de perfil, mas somente
   * quando o usuário ainda não tem uma. Assim, uma foto escolhida por ele nunca
   * é sobrescrita nos logins seguintes. Nunca lança: falha aqui não impede o login.
   */
  private async importGooglePicture(user: User, rawUrl?: string | null) {
    if (user.profilePicture) return
    const url = googlePictureUrl(rawUrl)
    if (!url) return

    try {
      const res = await fetch(url, {
        redirect: 'error',
        signal: AbortSignal.timeout(GOOGLE_PICTURE_TIMEOUT_MS),
      })
      const contentType = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
      if (!res.body) return
      if (
        !res.ok ||
        !GOOGLE_PICTURE_TYPES.has(contentType ?? '') ||
        Number(res.headers.get('content-length')) > GOOGLE_PICTURE_MAX_BYTES
      ) {
        await res.body.cancel()
        return
      }

      const chunks: Uint8Array[] = []
      let size = 0
      const reader = res.body.getReader()
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          size += value.byteLength
          if (size > GOOGLE_PICTURE_MAX_BYTES) {
            await reader.cancel()
            return
          }
          chunks.push(value)
        }
      } finally {
        reader.releaseLock()
      }
      if (!size) return

      // Só grava se o usuário ainda não tiver foto: se outra requisição definiu uma nesse
      // meio tempo, a dele vence.
      const picturePath = await saveProfilePicture(user.id, Buffer.concat(chunks, size), {
        onlyIfEmpty: true,
      })
      if (picturePath) user.profilePicture = picturePath
      else await user.refresh()
    } catch (error) {
      console.error('Erro ao importar foto do Google:', error)
    }
  }

  private async startSession(
    { request, response }: HttpContext,
    user: User,
    googlePicture?: string | null
  ) {
    await this.rewardInvite(user).catch((error) => console.error('Erro ao premiar convite:', error))
    await this.importGooglePicture(user, googlePicture)
    const token = await User.accessTokens.create(user)

    await AuditLog.create({
      userId: user.id,
      action: 'auth.login',
      entityType: 'user',
      entityId: user.id,
      details: { email: user.email },
      ipAddress: request.ip(),
      userAgent: request.header('user-agent') || null,
    })

    return response.ok({
      success: true,
      message: 'Login realizado com sucesso',
      data: {
        user: {
          id: user.id,
          name: user.fullName,
          email: user.email,
          profilePicture: user.profilePicture || null,
        },
        token: token.value!.release(),
      },
    })
  }

  /**
   * Fazer logout
   */
  async logout({ auth, request, response }: HttpContext) {
    try {
      const user = auth.user!
      await User.accessTokens.delete(user, user.currentAccessToken.identifier)

      await AuditLog.create({
        userId: user.id,
        action: 'auth.logout',
        entityType: 'user',
        entityId: user.id,
        details: { email: user.email },
        ipAddress: request.ip(),
        userAgent: request.header('user-agent') || null,
      })

      return response.ok({
        success: true,
        message: 'Logout realizado com sucesso',
      })
    } catch (error) {
      return response.badRequest({
        success: false,
        message: 'Erro ao fazer logout',
      })
    }
  }

  /**
   * Obter dados do usuário autenticado
   */
  async me({ auth, response }: HttpContext) {
    try {
      const user = auth.user!

      return response.ok({
        success: true,
        data: {
          id: user.id,
          name: user.fullName,
          email: user.email,
          profilePicture: user.profilePicture || null,
        },
      })
    } catch (error) {
      return response.unauthorized({
        success: false,
        message: 'Não autenticado',
      })
    }
  }

  /**
   * Obter estatísticas do usuário
   */
  async stats({ auth, response }: HttpContext) {
    try {
      const user = auth.user!

      // Carregar planos de leitura do usuário
      await user.load('readingPlans')

      // Buscar plano ativo
      const activePlan = user.readingPlans.find((plan) => plan.isActive)

      let stats = {
        totalChaptersRead: 0,
        totalQuizzesCompleted: 0,
        currentStreak: 0,
        longestStreak: 0,
        readingStatus: 'sem-plano' as 'em-dia' | 'atrasado' | 'sem-plano',
        daysLate: 0,
        completedDays: 0,
        totalDays: 0,
        planProgress: 0,
      }

      if (activePlan) {
        // Buscar todas as leituras do plano

        const planReadings = await db
          .from('reading_progress')
          .where('reading_plan_id', activePlan.id)
          .orderBy('day')

        // Contar leituras completadas
        const completedReadings = planReadings.filter((r: any) => r.is_completed)

        // Calcular capítulos lidos
        const totalChaptersRead = completedReadings.reduce((sum: number, reading: any) => {
          return sum + (reading.end_chapter - reading.start_chapter + 1)
        }, 0)

        // Um dia só está concluído quando todas as suas leituras foram feitas.
        const completedDaysSet = new Set(completedReadings.map((r: any) => r.day))
        for (const reading of planReadings) {
          if (!reading.is_completed) completedDaysSet.delete(reading.day)
        }
        const completedDays = completedDaysSet.size

        // As leituras são geradas em lotes; a duração vem do plano completo.
        const totalDays = activePlan.totalDays

        // Calcular streaks (sequência de dias consecutivos)
        const { currentStreak, longestStreak } = this.calculateStreaks(planReadings)

        // Calcular status de leitura
        const today = new Date()
        today.setHours(0, 0, 0, 0)

        const planStartDate = new Date(activePlan.startDate.toJSDate())
        planStartDate.setHours(0, 0, 0, 0)

        const daysPassed = Math.floor(
          (today.getTime() - planStartDate.getTime()) / (1000 * 60 * 60 * 24)
        )

        const expectedDayByDate = Math.min(daysPassed + 1, totalDays)
        const isLate = completedDays < expectedDayByDate - 1
        const daysLate = isLate ? expectedDayByDate - 1 - completedDays : 0

        stats = {
          totalChaptersRead,
          currentStreak,
          longestStreak,
          readingStatus: isLate ? 'atrasado' : 'em-dia',
          daysLate,
          completedDays,
          totalDays,
          planProgress: totalDays > 0 ? Math.round((completedDays / totalDays) * 100) : 0,
          totalQuizzesCompleted: 0, // Será calculado abaixo
        }
      }

      // Buscar questionários completados (score >= 7)
      const quizResults = await db
        .from('quiz_results')
        .where('user_id', user.id)
        .where('score', '>=', 7)
        .count('* as total')

      stats.totalQuizzesCompleted = quizResults[0]?.total || 0

      return response.ok({
        success: true,
        data: stats,
      })
    } catch (error) {
      console.error('Erro ao buscar estatísticas:', error)
      return response.badRequest({
        success: false,
        message: 'Erro ao buscar estatísticas do usuário',
      })
    }
  }

  /**
   * Calcular sequências de dias consecutivos
   */
  private calculateStreaks(planReadings: any[]) {
    // Agrupar por dia e verificar se está completo
    const dayMap = new Map<number, boolean>()

    for (const reading of planReadings) {
      const day = reading.day
      if (!dayMap.has(day)) {
        dayMap.set(day, true)
      }
      // Se alguma leitura do dia não está completa, o dia não está completo
      if (!reading.is_completed) {
        dayMap.set(day, false)
      }
    }

    // Converter para array ordenado
    const days = Array.from(dayMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([day, isCompleted]) => ({ day, isCompleted }))

    let currentStreak = 0
    let longestStreak = 0
    let tempStreak = 0

    for (let i = 0; i < days.length; i++) {
      if (days[i].isCompleted) {
        tempStreak++
        if (tempStreak > longestStreak) {
          longestStreak = tempStreak
        }
      } else {
        // Se chegou em um dia não completado, resetar streak temporário
        if (i === 0 || !days[i - 1].isCompleted) {
          tempStreak = 0
        } else {
          currentStreak = tempStreak
          tempStreak = 0
        }
      }
    }

    // Se terminou com uma sequência, ela é a atual
    if (tempStreak > 0) {
      currentStreak = tempStreak
    }

    return { currentStreak, longestStreak }
  }

  /**
   * Atualizar perfil do usuário
   */
  async updateProfile({ auth, request, response }: HttpContext) {
    try {
      const user = auth.user!
      const payload = request.only(['name'])

      if (payload.name !== undefined) {
        const { name } = await request.validateUsing(updateProfileValidator)

        if (name !== user.fullName) {
          const oldName = user.fullName
          user.fullName = name
          await user.save()

          await AuditLog.create({
            userId: user.id,
            action: 'profile.name_update',
            entityType: 'user',
            entityId: user.id,
            details: { oldName, newName: name },
            ipAddress: request.ip(),
            userAgent: request.header('user-agent') || null,
          })
        }
      }

      return response.ok({
        success: true,
        message: 'Perfil atualizado com sucesso',
        data: {
          id: user.id,
          name: user.fullName,
          email: user.email,
          profilePicture: user.profilePicture || null,
        },
      })
    } catch (error: any) {
      const validationMessage = Array.isArray(error?.messages)
        ? error.messages.map((m: any) => m.message).join(', ')
        : null

      return response.badRequest({
        success: false,
        message: validationMessage || 'Erro ao atualizar perfil',
      })
    }
  }

  /**
   * Upload de foto de perfil
   */
  async uploadProfilePicture({ auth, request, response }: HttpContext) {
    try {
      const user = auth.user!

      const image = request.file('image', { size: '5mb' })

      if (!image) {
        return response.badRequest({
          success: false,
          message: 'Nenhuma imagem enviada',
        })
      }

      if (!image.isValid) {
        return response.badRequest({
          success: false,
          message: image.errors.map((e) => e.message).join(', '),
        })
      }

      // A imagem é guardada no banco; o tipo é conferido pelo conteúdo, não pelo nome do arquivo.
      const buffer = await readFile(image.tmpPath!)
      const picturePath = await saveProfilePicture(user.id, buffer)
      if (!picturePath) {
        return response.badRequest({
          success: false,
          message: 'Envie uma imagem JPEG, PNG ou WebP de até 5 MB.',
        })
      }

      return response.ok({
        success: true,
        message: 'Foto de perfil atualizada com sucesso',
        data: {
          profilePicture: picturePath,
        },
      })
    } catch (error) {
      console.error('Erro ao fazer upload da foto de perfil:', error)
      return response.badRequest({
        success: false,
        message: 'Erro ao fazer upload da imagem',
      })
    }
  }

  /**
   * Servir foto de perfil publicamente
   */
  async getProfilePicture({ params, response }: HttpContext) {
    try {
      const fileName = String(params.fileName || '').trim()

      if (!fileName || !/^[a-z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(fileName)) {
        return response.badRequest({
          success: false,
          message: 'Nome de arquivo inválido',
        })
      }

      const stored = await findStoredProfilePicture(fileName)
      if (stored) {
        response.header('Content-Type', stored.contentType)
        response.header('Cache-Control', 'public, max-age=86400')
        response.header('X-Content-Type-Options', 'nosniff')
        return response.send(stored.data)
      }

      // Fotos enviadas antes do armazenamento no banco continuam em arquivo.
      const filePath = app.publicPath(`uploads/profile-pictures/${fileName}`)
      if (!existsSync(filePath)) {
        return response.notFound({
          success: false,
          message: 'Imagem não encontrada',
        })
      }

      const ext = path.extname(fileName).toLowerCase()
      const contentTypeByExt: Record<string, string> = {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.webp': 'image/webp',
      }

      response.header('Content-Type', contentTypeByExt[ext] || 'application/octet-stream')
      response.header('Cache-Control', 'public, max-age=86400')

      return response.stream(createReadStream(filePath))
    } catch (error) {
      console.error('Erro ao servir foto de perfil:', error)
      return response.status(500).send({
        success: false,
        message: 'Erro ao carregar imagem de perfil',
      })
    }
  }

  /**
   * Remover foto de perfil
   */
  async removeProfilePicture({ auth, response }: HttpContext) {
    try {
      await removeProfilePicture(auth.user!.id)

      return response.ok({
        success: true,
        message: 'Foto de perfil removida com sucesso',
      })
    } catch (error) {
      console.error('Erro ao remover foto de perfil:', error)
      return response.badRequest({
        success: false,
        message: 'Erro ao remover a foto de perfil',
      })
    }
  }
}
