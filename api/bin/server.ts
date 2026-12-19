/*
|--------------------------------------------------------------------------
| HTTP server entrypoint
|--------------------------------------------------------------------------
|
| The "server.ts" file is the entrypoint for starting the AdonisJS HTTP
| server. Either you can run this file directly or use the "serve"
| command to run this file and monitor file changes
|
*/

import 'reflect-metadata'
import { Ignitor, prettyPrintError } from '@adonisjs/core'
import { createServer } from 'node:http'

let closeCommunitySocket: (() => void) | undefined
let stopNoteModeration: (() => Promise<void>) | undefined
let attachCommunitySocket: typeof import('#services/community_socket').attachCommunitySocket

/**
 * URL to the application root. AdonisJS need it to resolve
 * paths to file and directories for scaffolding commands
 */
const APP_ROOT = new URL('../', import.meta.url)

/**
 * The importer is used to import files in context of the
 * application.
 */
const IMPORTER = (filePath: string) => {
  if (filePath.startsWith('./') || filePath.startsWith('../')) {
    return import(new URL(filePath, APP_ROOT).href)
  }
  return import(filePath)
}

new Ignitor(APP_ROOT, { importer: IMPORTER })
  .tap((app) => {
    app.booting(async () => {
      await import('#start/env')
    })
    app.booted(async () => {
      const community = await import('#services/community_socket')
      attachCommunitySocket = community.attachCommunitySocket
      const moderation = await import('#services/note_moderation_service')
      stopNoteModeration = moderation.startNoteModerationWorker()
    })
    const terminate = async () => {
      closeCommunitySocket?.()
      await stopNoteModeration?.()
      return app.terminate()
    }
    app.listen('SIGTERM', terminate)
    app.listenIf(app.managedByPm2, 'SIGINT', terminate)
  })
  .httpServer()
  .start((handler) => {
    const server = createServer(handler)
    closeCommunitySocket = attachCommunitySocket(server)
    return server
  })
  .catch((error) => {
    process.exitCode = 1
    prettyPrintError(error)
  })
