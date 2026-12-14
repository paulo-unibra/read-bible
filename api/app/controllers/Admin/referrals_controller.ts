import AuditLog from '#models/audit_log'
import db from '@adonisjs/lucid/services/db'
import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'

type Status = 'confirmed' | 'pending' | 'removed'
type Source = 'google' | 'email'

interface Filters {
  status: Status | null
  source: Source | null
  search: string
  referrerId: number | null
  from: string | null
  to: string | null
}

const STATUSES: Status[] = ['confirmed', 'pending', 'removed']
const SOURCES: Source[] = ['google', 'email']
const SORT_COLUMNS: Record<string, string> = {
  createdAt: 'r.created_at',
  rewardedAt: 'r.rewarded_at',
  referrer: 'referrer.full_name',
  referred: 'referred.full_name',
  points: 'r.reward_points',
}
const DEFAULT_LIMIT = 50
const MAX_LIMIT = 100
const MAX_EXPORT_ROWS = 50_000
const DISPLAY_ZONE = 'America/Sao_Paulo'
const STATUS_LABELS: Record<Status, string> = {
  confirmed: 'Confirmado',
  pending: 'Pendente',
  removed: 'Conta removida',
}

const COLUMNS = [
  'r.id',
  'r.reward_points',
  'r.referrer_id',
  'referrer.full_name as referrer_name',
  'referrer.email as referrer_email',
  'r.referred_user_id',
  'referred.full_name as referred_name',
  'referred.email as referred_email',
  'ic.code as invite_code',
]
// Datas lidas como texto (UTC, convenção do projeto): independem do fuso do driver.
const EXTRA_COLUMNS = [
  'cast(r.created_at as char) as invited_at',
  'cast(r.rewarded_at as char) as rewarded_at',
  '(referred.google_sub is not null) as via_google',
]

type Row = Record<string, any>

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

function integer(value: unknown, fallback: number, min: number, max: number) {
  const parsed = Number.parseInt(String(value ?? ''), 10)
  return Number.isFinite(parsed) ? Math.min(Math.max(parsed, min), max) : fallback
}

function sqlDate(value: unknown) {
  const raw = text(value)
  if (!raw) return null
  const parsed = DateTime.fromISO(raw)
  return parsed.isValid ? parsed.toUTC().toSQL({ includeOffset: false }) : null
}

function readFilters(qs: Record<string, unknown>): Filters {
  const status = text(qs.status) as Status
  const source = text(qs.source) as Source
  const referrerId = integer(qs.referrerId, 0, 0, 2_147_483_647)
  return {
    status: STATUSES.includes(status) ? status : null,
    source: SOURCES.includes(source) ? source : null,
    search: text(qs.search).slice(0, 100),
    referrerId: referrerId > 0 ? referrerId : null,
    from: sqlDate(qs.from),
    to: sqlDate(qs.to),
  }
}

function readSort(qs: Record<string, unknown>) {
  const key = text(qs.sort)
  return {
    column: SORT_COLUMNS[key] ?? SORT_COLUMNS.createdAt,
    direction: text(qs.order).toLowerCase() === 'asc' ? ('asc' as const) : ('desc' as const),
  }
}

/**
 * Query base compartilhada por lista, resumo e exportação, para que os três
 * sempre enxerguem exatamente o mesmo conjunto de convites.
 */
function baseQuery(filters: Filters, ignoreStatus = false) {
  const query = db
    .from('user_referrals as r')
    .leftJoin('users as referrer', 'referrer.id', 'r.referrer_id')
    .leftJoin('users as referred', 'referred.id', 'r.referred_user_id')
    .leftJoin('invite_codes as ic', 'ic.user_id', 'r.referrer_id')

  if (!ignoreStatus) {
    if (filters.status === 'confirmed') query.whereNotNull('r.rewarded_at')
    if (filters.status === 'pending') {
      query.whereNull('r.rewarded_at').whereNotNull('r.referred_user_id')
    }
    if (filters.status === 'removed') {
      query.whereNull('r.rewarded_at').whereNull('r.referred_user_id')
    }
  }
  if (filters.source === 'google') query.whereNotNull('referred.google_sub')
  if (filters.source === 'email') {
    query.whereNotNull('referred.id').whereNull('referred.google_sub')
  }
  if (filters.referrerId) query.where('r.referrer_id', filters.referrerId)
  if (filters.from) query.where('r.created_at', '>=', filters.from)
  if (filters.to) query.where('r.created_at', '<=', filters.to)
  if (filters.search) {
    const term = `%${filters.search.replace(/[\\%_]/g, '\\$&')}%`
    query.where((group) => {
      group
        .where('referrer.full_name', 'like', term)
        .orWhere('referrer.email', 'like', term)
        .orWhere('referred.full_name', 'like', term)
        .orWhere('referred.email', 'like', term)
        .orWhere('ic.code', 'like', term)
    })
  }
  return query
}

function isoDate(value: unknown) {
  if (!value) return null
  const parsed = DateTime.fromSQL(String(value), { zone: 'utc' })
  return parsed.isValid ? parsed.toISO() : null
}

function displayDate(iso: string | null) {
  const parsed = iso ? DateTime.fromISO(iso) : null
  return parsed?.isValid ? parsed.setZone(DISPLAY_ZONE).toFormat('dd/LL/yyyy HH:mm') : ''
}

function statusOf(row: Row): Status {
  if (row.rewarded_at) return 'confirmed'
  return row.referred_user_id ? 'pending' : 'removed'
}

function serialize(row: Row) {
  const status = statusOf(row)
  return {
    id: row.id as number,
    invitedAt: isoDate(row.invited_at),
    rewardedAt: isoDate(row.rewarded_at),
    status,
    pointsAwarded: status === 'confirmed' ? Number(row.reward_points) : 0,
    inviteCode: (row.invite_code as string | null) ?? null,
    referrer: {
      id: row.referrer_id as number,
      name: (row.referrer_name as string | null) ?? null,
      email: (row.referrer_email as string | null) ?? null,
    },
    referred: row.referred_user_id
      ? {
          id: row.referred_user_id as number,
          name: (row.referred_name as string | null) ?? null,
          email: (row.referred_email as string | null) ?? null,
          source: Number(row.via_google) === 1 ? ('google' as const) : ('email' as const),
        }
      : null,
  }
}

// Nomes vêm de perfis do Google ou do cadastro: neutraliza fórmulas de planilha.
function csvCell(value: unknown) {
  let content = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(content)) content = `'${content}`
  return /[";\r\n]/.test(content) ? `"${content.replace(/"/g, '""')}"` : content
}

export default class ReferralsController {
  /**
   * GET /admin/referrals?search=&status=&source=&referrerId=&from=&to=&sort=&order=&page=&limit=
   */
  async index({ request, response }: HttpContext) {
    try {
      const qs = request.qs()
      const filters = readFilters(qs)
      const limit = integer(qs.limit, DEFAULT_LIMIT, 1, MAX_LIMIT)
      const { column, direction } = readSort(qs)

      const counted = await baseQuery(filters).count('* as total').first()
      const total = Number(counted?.total ?? 0)
      const lastPage = Math.max(1, Math.ceil(total / limit))
      const page = Math.min(integer(qs.page, 1, 1, 1_000_000), lastPage)

      const rows = await baseQuery(filters)
        .select(COLUMNS)
        .select(EXTRA_COLUMNS.map((expression) => db.raw(expression)))
        .orderBy(column, direction)
        .orderBy('r.id', 'desc')
        .limit(limit)
        .offset((page - 1) * limit)

      return response.ok({
        data: rows.map(serialize),
        meta: { total, perPage: limit, currentPage: page, lastPage },
      })
    } catch (error) {
      console.error('Erro ao listar convites:', error)
      return response.internalServerError({ error: 'Erro ao listar convites' })
    }
  }

  /**
   * GET /admin/referrals/stats — mesmos filtros da lista, exceto o de status,
   * para que os cards mostrem sempre a divisão completa do recorte.
   */
  async stats({ request, response }: HttpContext) {
    try {
      const filters = readFilters(request.qs())
      const totals = await baseQuery(filters, true)
        .select(
          db.raw(`
            count(*) as total,
            coalesce(sum(case when r.rewarded_at is not null then 1 else 0 end), 0) as confirmed,
            coalesce(sum(case when r.rewarded_at is null and r.referred_user_id is not null then 1 else 0 end), 0) as pending,
            coalesce(sum(case when r.rewarded_at is null and r.referred_user_id is null then 1 else 0 end), 0) as removed,
            coalesce(sum(case when r.rewarded_at is not null then r.reward_points else 0 end), 0) as points,
            count(distinct r.referrer_id) as referrers,
            coalesce(sum(case when referred.google_sub is not null then 1 else 0 end), 0) as via_google,
            coalesce(sum(case when referred.id is not null and referred.google_sub is null then 1 else 0 end), 0) as via_email
          `)
        )
        .first()

      const top = await baseQuery(filters, true)
        .select('r.referrer_id', 'referrer.full_name as name', 'referrer.email as email')
        .select('ic.code as invite_code')
        .select(
          db.raw('count(*) as invites'),
          db.raw(
            'coalesce(sum(case when r.rewarded_at is not null then 1 else 0 end), 0) as confirmed'
          ),
          db.raw(
            'coalesce(sum(case when r.rewarded_at is not null then r.reward_points else 0 end), 0) as points'
          )
        )
        .groupBy('r.referrer_id', 'referrer.full_name', 'referrer.email', 'ic.code')
        .orderBy('invites', 'desc')
        .orderBy('r.referrer_id', 'asc')
        .limit(10)

      return response.ok({
        data: {
          total: Number(totals?.total ?? 0),
          confirmed: Number(totals?.confirmed ?? 0),
          pending: Number(totals?.pending ?? 0),
          removed: Number(totals?.removed ?? 0),
          pointsAwarded: Number(totals?.points ?? 0),
          referrers: Number(totals?.referrers ?? 0),
          viaGoogle: Number(totals?.via_google ?? 0),
          viaEmail: Number(totals?.via_email ?? 0),
          topReferrers: top.map((row) => ({
            id: row.referrer_id as number,
            name: (row.name as string | null) ?? null,
            email: (row.email as string | null) ?? null,
            inviteCode: (row.invite_code as string | null) ?? null,
            invites: Number(row.invites),
            confirmed: Number(row.confirmed),
            points: Number(row.points),
          })),
        },
      })
    } catch (error) {
      console.error('Erro ao calcular resumo de convites:', error)
      return response.internalServerError({ error: 'Erro ao calcular resumo de convites' })
    }
  }

  /**
   * GET /admin/referrals/export — CSV (separador ";" e BOM, para abrir direto no Excel pt-BR)
   * com todos os convites do filtro, ignorando a paginação.
   */
  async export({ request, response, auth }: HttpContext) {
    try {
      const qs = request.qs()
      const filters = readFilters(qs)
      const { column, direction } = readSort(qs)

      const rows = await baseQuery(filters)
        .select(COLUMNS)
        .select(EXTRA_COLUMNS.map((expression) => db.raw(expression)))
        .orderBy(column, direction)
        .orderBy('r.id', 'desc')
        .limit(MAX_EXPORT_ROWS + 1)

      if (rows.length > MAX_EXPORT_ROWS) {
        return response.unprocessableEntity({
          error: `A exportação aceita até ${MAX_EXPORT_ROWS.toLocaleString('pt-BR')} convites. Refine os filtros e tente novamente.`,
        })
      }

      const header = [
        'ID',
        'Data do convite',
        'Código usado',
        'Convidante',
        'E-mail do convidante',
        'Convidado',
        'E-mail do convidado',
        'Origem do cadastro',
        'Status',
        'Pontos concedidos',
        'Data da confirmação',
      ]
      const lines = [
        header,
        ...rows
          .map(serialize)
          .map((item) => [
            item.id,
            displayDate(item.invitedAt),
            item.inviteCode,
            item.referrer.name,
            item.referrer.email,
            item.referred?.name,
            item.referred?.email,
            item.referred ? (item.referred.source === 'google' ? 'Google' : 'E-mail e senha') : '',
            STATUS_LABELS[item.status],
            item.pointsAwarded,
            displayDate(item.rewardedAt),
          ]),
      ]
        .map((line) => line.map(csvCell).join(';'))
        .join('\r\n')

      await AuditLog.create({
        userId: auth.user?.id ?? null,
        action: 'admin.referrals_export',
        entityType: 'referral',
        entityId: null,
        details: { rows: rows.length, filters },
        ipAddress: request.ip(),
        userAgent: request.header('user-agent') || null,
      }).catch(() => {})

      const stamp = DateTime.now().setZone(DISPLAY_ZONE).toFormat('yyyyLLdd-HHmm')
      response.header('Cache-Control', 'no-store')
      response.header('Content-Disposition', `attachment; filename="convites-${stamp}.csv"`)
      return response.type('text/csv; charset=utf-8').send(`\uFEFF${lines}\r\n`)
    } catch (error) {
      console.error('Erro ao exportar convites:', error)
      return response.internalServerError({ error: 'Erro ao exportar convites' })
    }
  }
}
