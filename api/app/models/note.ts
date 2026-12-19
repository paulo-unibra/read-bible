import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import User from './user.js'

export default class Note extends BaseModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare userId: number

  // Nulos em notas livres (sem versículo).
  @column()
  declare bookId: number | null

  @column()
  declare bookName: string | null

  @column()
  declare chapterNumber: number | null

  @column({
    prepare: (value: number[]) => JSON.stringify(value),
    // MySQL com tipo JSON entrega a lista pronta; MariaDB (LONGTEXT) entrega texto.
    consume: (value: string | number[]) => (typeof value === 'string' ? JSON.parse(value) : value),
  })
  declare verseNumbers: number[]

  @column()
  declare verseText: string | null

  @column()
  declare note: string

  @column()
  declare font: 'default' | 'serif' | 'mono'

  @column()
  declare isPrivate: boolean

  @column({ consume: (value: boolean | number) => Boolean(value) })
  declare communityHidden: boolean

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>
}
