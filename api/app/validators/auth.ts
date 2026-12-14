import vine from '@vinejs/vine'

/**
 * Validator para registro de usuário
 */
export const registerValidator = vine.compile(
  vine.object({
    name: vine
      .string()
      .trim()
      .minLength(3)
      .maxLength(100)
      .regex(/^[^@]+$/),
    email: vine.string().trim().email().normalizeEmail(),
    inviteCode: vine
      .string()
      .trim()
      .regex(/^[a-fA-F0-9]{12}$/)
      .optional(),
    password: vine.string().minLength(6).maxLength(100),
  })
)

/**
 * Validator para atualização de perfil
 */
export const updateProfileValidator = vine.compile(
  vine.object({
    name: vine
      .string()
      .trim()
      .minLength(3)
      .maxLength(100)
      .regex(/^[^@]+$/),
  })
)

/**
 * Validator para login
 */
export const loginValidator = vine.compile(
  vine.object({
    email: vine.string().trim().email().normalizeEmail(),
    password: vine.string(),
  })
)

export const googleEmailValidator = vine.compile(vine.string().email().normalizeEmail())

export const googleValidator = vine.compile(
  vine.object({
    idToken: vine.string().maxLength(8192),
    password: vine.string().optional(),
    inviteCode: vine
      .string()
      .trim()
      .regex(/^[a-fA-F0-9]{12}$/)
      .optional(),
  })
)
