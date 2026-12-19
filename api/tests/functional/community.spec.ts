import { test } from '@japa/runner'
import server from '@adonisjs/core/services/server'
import User from '#models/user'
import { attachCommunitySocket } from '#services/community_socket'
import { WebSocket } from 'ws'
import { once } from 'node:events'
import type { Server } from 'node:http'
import db from '@adonisjs/lucid/services/db'
import { processNoteReview } from '#services/note_moderation_service'

test('public notes group distinct likes and send live score notices only to their author', async ({
  client,
  assert,
}) => {
  const httpServer = server.getNodeServer() as Server
  const address = httpServer.address() as { port: number }
  const stopSocket = attachCommunitySocket(httpServer)
  const users: User[] = []
  const sockets: WebSocket[] = []
  try {
    for (const name of ['Autora', 'Leitor Um', 'Leitora Dois']) {
      users.push(
        await User.create({
          fullName: name,
          email: `${users.length}-${Date.now()}@community.example`,
          password: 'test-password',
        })
      )
    }
    const tokens = await Promise.all(
      users.map(async (user) => (await User.accessTokens.create(user)).value!.release())
    )
    const headers = (index: number) => `Bearer ${tokens[index]}`
    const noteBody = {
      bookId: 1,
      bookName: 'Gênesis',
      chapterNumber: 1,
      verseNumbers: [1],
      verseText: 'Versículo',
      note: 'Anotação original',
    }
    const publicNote = await client
      .post('/notes')
      .header('Authorization', headers(0))
      .json(noteBody)
    publicNote.assertStatus(201)
    const id = publicNote.body().data.id
    const privateNote = await client
      .post('/notes')
      .header('Authorization', headers(0))
      .json({ ...noteBody, verseNumbers: [2], isPrivate: true })
    privateNote.assertStatus(201)
    const privateId = privateNote.body().data.id
    const feed = await client.get('/community/notes').header('Authorization', headers(1))
    feed.assertStatus(200)
    assert.deepEqual(
      feed.body().data.notes.map((note: { id: number }) => note.id),
      [id]
    )
    const getSocket = async (index: number) => {
      const socket = new WebSocket(`ws://127.0.0.1:${address.port}/community/ws`)
      sockets.push(socket)
      await once(socket, 'open')
      const ready = once(socket, 'message')
      socket.send(JSON.stringify({ token: tokens[index] }))
      assert.equal(JSON.parse(String((await ready)[0])).type, 'ready')
      return socket
    }
    const authorSocket = await getSocket(0)
    const otherSocket = await getSocket(1)
    let otherReceived = false
    otherSocket.on('message', () => {
      otherReceived = true
    })
    const like = (note: number, index: number) =>
      client.put(`/community/notes/${note}/like`).header('Authorization', headers(index))
    ;(await like(privateId, 1)).assertStatus(404)
    const ownLike = await like(id, 0)
    ownLike.assertStatus(200)
    assert.equal(ownLike.body().data.likes, 1)
    const ownComment = await client
      .post(`/community/notes/${id}/comments`)
      .header('Authorization', headers(0))
      .json({ text: 'Comentário da autora' })
    ownComment.assertStatus(201)
    const ownScore = await client.get('/tamagoshi').header('Authorization', headers(0))
    assert.equal(ownScore.body().data.score.points, 0)
    const event = once(authorSocket, 'message')
    const duplicates = await Promise.all([like(id, 1), like(id, 1)])
    duplicates.forEach((result) => {
      result.assertStatus(200)
      assert.equal(result.body().data.likes, 2)
    })
    assert.deepEqual(JSON.parse(String((await event)[0])), {
      type: 'community-change',
      score: true,
    })
    const secondLikeEvent = once(authorSocket, 'message')
    ;(await like(id, 2)).assertStatus(200)
    await secondLikeEvent
    const score = await client.get('/tamagoshi').header('Authorization', headers(0))
    assert.equal(score.body().data.score.noteLikePoints, 2)
    const notifications = await client
      .get('/community/notifications')
      .header('Authorization', headers(0))
    notifications.assertStatus(200)
    const { unread, items } = notifications.body().data
    assert.equal(unread, 1)
    assert.equal(items[0].count, 2)
    assert.equal(items[0].actor, 'Leitora Dois')
    assert.isFalse(otherReceived)
    const readEvent = once(authorSocket, 'message')
    ;(
      await client
        .put(`/community/notifications/${id}/read`)
        .header('Authorization', headers(0))
        .json({ through: items[0].id })
    ).assertStatus(200)
    await readEvent
    ;(
      await client.get('/community/notifications/unread').header('Authorization', headers(0))
    ).assertBodyContains({ data: { unread: 0 } })
    const unlikeEvent = once(authorSocket, 'message')
    ;(
      await client.delete(`/community/notes/${id}/like`).header('Authorization', headers(1))
    ).assertStatus(200)
    await unlikeEvent
    const after = await client.get('/tamagoshi').header('Authorization', headers(0))
    assert.equal(after.body().data.score.noteLikePoints, 1)
    const commentEvent = once(authorSocket, 'message')
    const guestComment = await client
      .post(`/community/notes/${id}/comments`)
      .header('Authorization', headers(1))
      .json({ text: 'Gostei da reflexão!' })
    guestComment.assertStatus(201)
    assert.deepEqual(JSON.parse(String((await commentEvent)[0])), {
      type: 'community-change',
      score: true,
    })
    // O app novo declara suporte a decimais pelo cabeçalho e vê o valor exato.
    const withComment = await client
      .get('/tamagoshi')
      .header('Authorization', headers(0))
      .header('x-decimal-points', '1')
    assert.equal(withComment.body().data.score.noteCommentPoints, 1.5)
    assert.equal(withComment.body().data.score.points, 2.5)
    const ranking = await client
      .get('/tamagoshi/ranking')
      .header('Authorization', headers(0))
      .header('x-decimal-points', '1')
    assert.equal(ranking.body().data.own.points, 2.5)
    // Versões antigas do app não declaram e só aceitam inteiros: recebem o valor sem a fração.
    const legacy = await client.get('/tamagoshi').header('Authorization', headers(0))
    assert.equal(legacy.body().data.score.points, 2)
    assert.isTrue(Number.isSafeInteger(legacy.body().data.score.points))
    const legacyRanking = await client.get('/tamagoshi/ranking').header('Authorization', headers(0))
    assert.equal(legacyRanking.body().data.own.points, 2)
    assert.isTrue(
      legacyRanking
        .body()
        .data.entries.every((entry: { points: number }) => Number.isInteger(entry.points))
    )
    assert.equal(legacy.body().data.score.position, withComment.body().data.score.position)
    const comments = await client
      .get(`/community/notes/${id}/comments`)
      .header('Authorization', headers(1))
    comments.assertStatus(200)
    assert.deepEqual(
      comments.body().data.comments.map((item: { own: boolean }) => item.own),
      [true, false]
    )
    ;(
      await client.get(`/community/notes/${privateId}/comments`).header('Authorization', headers(1))
    ).assertStatus(404)
    const commentPath = `/community/notes/${id}/comments/${guestComment.body().data.id}`
    ;(await client.delete(commentPath).header('Authorization', headers(2))).assertStatus(404)
    ;(await client.delete(commentPath).header('Authorization', headers(1))).assertStatus(204)
    const removed = await client.get('/tamagoshi').header('Authorization', headers(0))
    assert.equal(removed.body().data.score.points, 1)
    ;(
      await client.put(`/notes/${id}`).header('Authorization', headers(0)).json({ isPrivate: true })
    ).assertStatus(200)
    ;(
      await client.get(`/community/notes?noteId=${id}`).header('Authorization', headers(2))
    ).assertBodyContains({ data: { notes: [] } })
  } finally {
    sockets.forEach((socket) => socket.terminate())
    stopSocket()
    if (users.length)
      await User.query()
        .whereIn(
          'id',
          users.map((user) => user.id)
        )
        .delete()
  }
})

test('community reports require two different accounts and a grounded moderation verdict', async ({
  client,
  assert,
}) => {
  const users: User[] = []
  try {
    for (const name of ['Autora', 'Primeiro leitor', 'Segundo leitor']) {
      users.push(
        await User.create({
          fullName: name,
          email: `report-${users.length}-${Date.now()}@example.invalid`,
          password: 'test-password',
        })
      )
    }
    const tokens = await Promise.all(
      users.map(async (user) => (await User.accessTokens.create(user)).value!.release())
    )
    const signed = (index: number) => `Bearer ${tokens[index]}`
    const noteData = {
      bookId: 1,
      bookName: 'Gênesis',
      chapterNumber: 1,
      verseNumbers: [1],
      verseText: 'Texto bíblico',
      note: 'Texto público de teste para verificar a moderação',
    }
    const created = await client.post('/notes').header('Authorization', signed(0)).json(noteData)
    created.assertStatus(201)
    const id = created.body().data.id
    const report = (index: number, reason: string) =>
      client
        .post(`/community/notes/${id}/report`)
        .header('Authorization', signed(index))
        .json({ reason })
    const feed = () =>
      client.get(`/community/notes?noteId=${id}`).header('Authorization', signed(1))
    ;(await report(0, 'spam')).assertStatus(403)
    ;(await report(1, 'spam')).assertBodyContains({ data: { alreadyReported: false } })
    ;(await report(1, 'hate')).assertBodyContains({ data: { alreadyReported: true } })
    assert.isNull(await db.from('note_reviews').where('note_id', id).first())
    ;(await report(2, 'harassment')).assertStatus(200)

    assert.lengthOf((await feed()).body().data.notes, 1)
    let reviewedInput:
      | Parameters<NonNullable<Parameters<typeof processNoteReview>[0]>>[0]
      | undefined
    // O MySQL arredonda o horário agendado para o segundo seguinte; torna a análise vencida.
    await db.from('note_reviews').where('note_id', id).update({ review_at: '2000-01-01 00:00:00' })
    await processNoteReview(async (input) => {
      reviewedInput = input
      return { violations: [{ reason: 'spam', field: 'text', quote: 'trecho inexistente' }] }
    })
    assert.sameMembers(reviewedInput!.reasons, ['harassment', 'spam'])
    assert.deepEqual(Object.keys(reviewedInput!).sort(), ['reasons', 'text', 'verseText'])
    assert.lengthOf((await feed()).body().data.notes, 1)
    assert.isNotNull((await db.from('note_reviews').where('note_id', id).first())!.review_at)

    await db.from('note_reviews').where('note_id', id).update({ review_at: '2000-01-01 00:00:00' })
    await processNoteReview(async () => ({
      violations: [{ reason: 'spam', field: 'text', quote: 'Texto público de teste' }],
    }))
    assert.isEmpty((await feed()).body().data.notes)
    const own = await client.get(`/notes/${id}`).header('Authorization', signed(0))
    own.assertStatus(200)
    assert.isTrue(own.body().data.communityHidden)
  } finally {
    if (users.length)
      await User.query()
        .whereIn(
          'id',
          users.map((user) => user.id)
        )
        .delete()
  }
})

test('free notes, filters and "my notes" respect verse, book and privacy', async ({
  client,
  assert,
}) => {
  const users: User[] = []
  try {
    for (const name of ['Autora livre', 'Leitor livre']) {
      users.push(
        await User.create({
          fullName: name,
          email: `free-${users.length}-${Date.now()}@example.invalid`,
          password: 'test-password',
        })
      )
    }
    const tokens = await Promise.all(
      users.map(async (user) => (await User.accessTokens.create(user)).value!.release())
    )
    const as = (index: number) => `Bearer ${tokens[index]}`
    const post = (body: object, index = 0) =>
      client.post('/notes').header('Authorization', as(index)).json(body)
    const verse = (bookId: number, bookName: string, extra: object = {}) => ({
      bookId,
      bookName,
      chapterNumber: 1,
      verseNumbers: [1],
      verseText: 'Texto do versículo',
      note: `nota ${bookName}`,
      ...extra,
    })
    const create = async (body: object) => {
      const result = await post(body)
      result.assertStatus(201)
      return result.body().data.id as number
    }
    const genesis = await create(verse(1, 'Gênesis'))
    const exodus = await create(verse(2, 'Êxodo'))
    const privateGenesis = await create(verse(1, 'Gênesis', { verseNumbers: [2], isPrivate: true }))
    const free = await create({ note: 'reflexão sem versículo', font: 'serif' })
    const privateFree = await create({ note: 'rascunho pessoal', isPrivate: true })

    // Dados do versículo só valem completos, e uma nota livre ainda precisa de texto.
    ;(await post({ note: 'incompleta', bookId: 1 })).assertStatus(400)
    ;(await post(verse(1, 'Gênesis', { verseNumbers: [] }))).assertStatus(400)
    ;(await post({ note: '   ' })).assertStatus(400)

    const feed = async (query: string, index = 1) => {
      const result = await client
        .get(`/community/notes?sort=recent${query}`)
        .header('Authorization', as(index))
      result.assertStatus(200)
      return result.body().data.notes as {
        id: number
        bookName: string | null
        verseNumbers: number[]
        verseText: string | null
        isPrivate: boolean
      }[]
    }
    const ids = (rows: { id: number }[]) => rows.map((row) => row.id)

    const all = await feed('')
    assert.includeMembers(ids(all), [genesis, exodus, free])
    assert.notIncludeMembers(ids(all), [privateGenesis, privateFree])
    const freeRow = all.find((row) => row.id === free)!
    assert.deepEqual([freeRow.bookName, freeRow.verseNumbers, freeRow.verseText], [null, [], null])

    const onlyFree = ids(await feed('&kind=free'))
    assert.include(onlyFree, free)
    assert.notIncludeMembers(onlyFree, [genesis, exodus])
    const onlyVerse = ids(await feed('&kind=verse'))
    assert.includeMembers(onlyVerse, [genesis, exodus])
    assert.notInclude(onlyVerse, free)
    const book1 = ids(await feed('&bookId=1'))
    assert.include(book1, genesis)
    assert.notIncludeMembers(book1, [exodus, free, privateGenesis])
    // O livro sobrepõe o tipo: notas livres nunca têm livro.
    assert.notInclude(ids(await feed('&bookId=1&kind=free')), free)
    ;(await client.get('/community/notes?bookId=abc').header('Authorization', as(1))).assertStatus(
      400
    )

    const books = await client.get('/community/books').header('Authorization', as(1))
    books.assertStatus(200)
    const listed = books.body().data.books as { bookId: number; name: string }[]
    assert.includeMembers(
      listed.map((book) => book.bookId),
      [1, 2]
    )
    assert.equal(listed.find((book) => book.bookId === 1)!.name, 'Gênesis')

    // A lista geral de notas (usada pelas telas de versículos, inclusive em apps antigos) não traz notas livres.
    const noteList = await client.get('/notes').header('Authorization', as(0))
    noteList.assertStatus(200)
    const noteListIds = noteList.body().data.map((row: { id: number }) => row.id)
    assert.includeMembers(noteListIds, [genesis, exodus, privateGenesis])
    assert.notIncludeMembers(noteListIds, [free, privateFree])
    ;(await client.get(`/notes/${free}`).header('Authorization', as(0))).assertStatus(200)

    // Minhas notas: todas as minhas, inclusive privadas, e nunca as de outra pessoa.
    const mine = await feed('&scope=mine', 0)
    assert.sameMembers(ids(mine), [genesis, exodus, privateGenesis, free, privateFree])
    assert.isTrue(mine.find((row) => row.id === privateFree)!.isPrivate)
    assert.isEmpty(await feed('&scope=mine', 1))
    assert.sameMembers(ids(await feed('&scope=mine&kind=free', 0)), [free, privateFree])
    assert.sameMembers(ids(await feed('&scope=mine&bookId=1', 0)), [genesis, privateGenesis])
    const myBooks = await client.get('/community/books?scope=mine').header('Authorization', as(0))
    assert.sameMembers(
      myBooks.body().data.books.map((book: { bookId: number }) => book.bookId),
      [1, 2]
    )
    assert.isEmpty(
      (await client.get('/community/books?scope=mine').header('Authorization', as(1))).body().data
        .books
    )

    // Trocar a visibilidade tira a nota da Comunidade e a devolve.
    const visibility = (isPrivate: boolean) =>
      client.put(`/notes/${free}`).header('Authorization', as(0)).json({ isPrivate })
    ;(await visibility(true)).assertStatus(200)
    assert.notInclude(ids(await feed('')), free)
    assert.isTrue((await feed('&scope=mine', 0)).find((row) => row.id === free)!.isPrivate)
    ;(await visibility(false)).assertStatus(200)
    assert.include(ids(await feed('')), free)

    // A nota livre participa das curtidas, notificações e da moderação como as demais.
    ;(
      await client.put(`/community/notes/${free}/like`).header('Authorization', as(1))
    ).assertStatus(200)
    const notifications = await client
      .get('/community/notifications')
      .header('Authorization', as(0))
    const item = notifications
      .body()
      .data.items.find((entry: { noteId: number }) => entry.noteId === free)
    assert.equal(item.reference, 'Nota livre')

    const report = (index: number, reason: string) =>
      client
        .post(`/community/notes/${free}/report`)
        .header('Authorization', as(index))
        .json({ reason })
    ;(await report(1, 'spam')).assertStatus(200)
    const third = await User.create({
      fullName: 'Terceiro',
      email: `free-3-${Date.now()}@example.invalid`,
      password: 'test-password',
    })
    users.push(third)
    tokens.push((await User.accessTokens.create(third)).value!.release())
    ;(await report(2, 'hate')).assertStatus(200)
    await db
      .from('note_reviews')
      .where('note_id', free)
      .update({ review_at: '2000-01-01 00:00:00' })
    let reviewed: { text: string; verseText: string } | undefined
    await processNoteReview(async (input) => {
      reviewed = input
      return { violations: [] }
    })
    assert.deepEqual([reviewed?.text, reviewed?.verseText], ['reflexão sem versículo', ''])
  } finally {
    if (users.length)
      await User.query()
        .whereIn(
          'id',
          users.map((user) => user.id)
        )
        .delete()
  }
})

test('sharing a note rewards the sharer once per note, up to a daily limit', async ({
  client,
  assert,
}) => {
  const users: User[] = []
  try {
    for (const name of ['Autora compartilha', 'Leitor compartilha']) {
      users.push(
        await User.create({
          fullName: name,
          email: `share-${users.length}-${Date.now()}@example.invalid`,
          password: 'test-password',
        })
      )
    }
    const tokens = await Promise.all(
      users.map(async (user) => (await User.accessTokens.create(user)).value!.release())
    )
    const as = (index: number) => `Bearer ${tokens[index]}`
    const create = async (verse: number, extra: object = {}) => {
      const result = await client
        .post('/notes')
        .header('Authorization', as(0))
        .json({
          bookId: 1,
          bookName: 'Gênesis',
          chapterNumber: 1,
          verseNumbers: [verse],
          verseText: `${verse} - Texto`,
          note: `nota ${verse}`,
          ...extra,
        })
      result.assertStatus(201)
      return result.body().data.id as number
    }
    const [n1, n2, n3, n4] = [await create(1), await create(2), await create(3), await create(4)]
    const privateNote = await create(5, { isPrivate: true })
    const hiddenNote = await create(6)
    await db.from('notes').where('id', hiddenNote).update({ community_hidden: true })

    const share = (note: number, index = 1) =>
      client.post(`/community/notes/${note}/share`).header('Authorization', as(index))
    const score = async (index = 1) =>
      (await client.get('/tamagoshi').header('Authorization', as(index))).body().data.score as {
        points: number
        noteSharePoints: number
      }

    const first = await share(n1)
    first.assertStatus(200)
    assert.deepEqual(first.body().data, { awarded: true, points: 3, reason: null })
    assert.deepEqual([(await score()).points, (await score()).noteSharePoints], [3, 3])

    // A mesma nota não pontua de novo.
    assert.deepEqual((await share(n1)).body().data, {
      awarded: false,
      points: 0,
      reason: 'already_shared',
    })
    assert.equal((await score()).points, 3)

    // Pedidos simultâneos da mesma nota pontuam uma única vez.
    const both = await Promise.all([share(n2), share(n2)])
    assert.equal(both.filter((result) => result.body().data.awarded).length, 1)
    assert.equal((await score()).points, 6)

    // Terceira nota do dia ainda pontua; a quarta bate no limite diário.
    assert.isTrue((await share(n3)).body().data.awarded)
    assert.equal((await score()).points, 9)
    assert.deepEqual((await share(n4)).body().data, {
      awarded: false,
      points: 0,
      reason: 'daily_limit',
    })
    assert.equal((await score()).points, 9)

    // Compartilhar o próprio texto pontua, inclusive se for privado (o limite é por usuário).
    assert.isTrue((await share(privateNote, 0)).body().data.awarded)
    assert.equal((await score(0)).noteSharePoints, 3)

    // Nota privada de outra pessoa, nota oculta pela moderação, nota inexistente e sem login.
    ;(await share(privateNote, 1)).assertStatus(404)
    ;(await share(hiddenNote, 1)).assertStatus(404)
    ;(await share(hiddenNote, 0)).assertStatus(404)
    ;(await share(999999999)).assertStatus(404)
    ;(await client.post(`/community/notes/${n4}/share`)).assertStatus(401)
    assert.equal((await score()).points, 9)
  } finally {
    if (users.length)
      await User.query()
        .whereIn(
          'id',
          users.map((user) => user.id)
        )
        .delete()
  }
})
