import type { Permission } from '@elegantsip/shared'
import type { SessionData } from './lib/sessions.js'

declare module 'fastify' {
  interface FastifyRequest {
    /**
     * Populated by the session hook in app.ts on every request; null when the
     * caller is anonymous. Routes use requireUser()/requireAdmin() rather than
     * reading this directly when authentication is mandatory.
     */
    session: SessionData | null
  }

  interface FastifyContextConfig {
    /**
     * What a staff route needs (packages/shared/src/permissions.ts). Every
     * /admin route must declare one; admin.ts refuses to boot otherwise and
     * answers 403 to any role the map does not list.
     */
    permission?: Permission
  }
}
