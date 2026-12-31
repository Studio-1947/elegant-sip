import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { ApiClientError, SESSION_ENDED_EVENT, type SessionUser } from '../lib/api'

const api = vi.hoisted(() => ({ auth: { me: vi.fn() } }))
vi.mock('../lib/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/api')>()), api }))

import { AuthProvider, useAuth } from './AuthContext'

const staff: SessionUser = { id: 'u1', email: 'staff@example.com', name: 'Staff', role: 'admin', emailVerified: true }

function Who() {
  const { user, loading } = useAuth()
  return <p>{loading ? 'loading' : user ? `signed in as ${user.role}` : 'signed out'}</p>
}

// Generous: the full suite runs many files at once on a busy machine.
const WAIT = { timeout: 5000 }

const ended = () => act(() => void window.dispatchEvent(new Event(SESSION_ENDED_EVENT)))

beforeEach(() => api.auth.me.mockReset())

describe('AuthProvider when a request is refused as signed out', () => {
  it('signs the page out once the server confirms the session has ended', async () => {
    api.auth.me.mockResolvedValueOnce({ user: staff })
    render(
      <AuthProvider>
        <Who />
      </AuthProvider>,
    )
    expect(await screen.findByText('signed in as admin', undefined, WAIT)).toBeTruthy()

    api.auth.me.mockResolvedValueOnce({ user: null })
    await ended()
    expect(await screen.findByText('signed out', undefined, WAIT)).toBeTruthy()
  })

  it('stays signed in through a network failure', async () => {
    api.auth.me.mockResolvedValueOnce({ user: staff })
    render(
      <AuthProvider>
        <Who />
      </AuthProvider>,
    )
    await screen.findByText('signed in as admin', undefined, WAIT)

    api.auth.me.mockRejectedValueOnce(new ApiClientError(0, 'network_error', 'offline'))
    await ended()
    await waitFor(() => expect(api.auth.me).toHaveBeenCalledTimes(2), WAIT)
    expect(screen.getByText('signed in as admin')).toBeTruthy()
  })

  it('does not ask the server when nobody is signed in', async () => {
    api.auth.me.mockResolvedValueOnce({ user: null })
    render(
      <AuthProvider>
        <Who />
      </AuthProvider>,
    )
    await screen.findByText('signed out', undefined, WAIT)
    await ended()
    expect(api.auth.me).toHaveBeenCalledTimes(1)
  })
})
