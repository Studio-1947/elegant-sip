import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { STAFF_ROLES, STAFF_ROLE_LABEL, type StaffRole } from '@elegantsip/shared/permissions'
import { useAuth } from '../AuthContext'
import { adminApi, type StaffMember } from '../../lib/adminApi'
import { cardClass, dangerButton, errorText, inputClass, labelClass, primaryButton, quietButton } from './adminUi'
import { useFeedback } from './ui/Feedback'
import { Spinner } from './ui/controls'

/* ────────────────────────────────────────────────────────────────────────────
 * Staff accounts (Super admin only). The API enforces every rule shown here:
 * no changes to your own account, and the last active Super admin stays.
 * ──────────────────────────────────────────────────────────────────────────── */

const ROLE_HELP: Record<StaffRole, string> = {
  admin: 'Everything, including prices, refunds, exports, settings and staff.',
  manager: 'Orders, shipments, returns, stock, messages and Insights. No prices, refunds, exports, settings or staff.',
}

export default function StaffPanel() {
  const { user } = useAuth()
  const { toast, confirm } = useFeedback()
  const [staff, setStaff] = useState<StaffMember[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState<StaffRole>('manager')

  const load = useCallback(
    () =>
      adminApi
        .staff()
        .then((r) => setStaff(r.staff))
        .catch((cause) => toast({ tone: 'error', text: errorText(cause, 'The staff list could not be loaded.') })),
    [toast],
  )

  useEffect(() => {
    void load()
  }, [load])

  const run = async (id: string, action: () => Promise<unknown>, done: string) => {
    setBusy(id)
    try {
      await action()
      toast({ tone: 'ok', text: done })
      await load()
    } catch (cause) {
      toast({ tone: 'error', text: errorText(cause, 'That change could not be made.') })
    } finally {
      setBusy(null)
    }
  }

  const add = async (event: FormEvent) => {
    event.preventDefault()
    if (!email.trim()) return
    setBusy('new')
    try {
      const result = await adminApi.addStaff({ email: email.trim(), name: name.trim() || undefined, role })
      toast({
        tone: 'ok',
        title: `${STAFF_ROLE_LABEL[role]} added`,
        text: result.created
          ? result.invited
            ? `We emailed ${result.member.email} a link to set a password.`
            : `The account was created, but the email did not send. Ask them to use "Forgot your password?" with ${result.member.email}.`
          : `${result.member.name} can sign in again and use the staff page.`,
      })
      setEmail('')
      setName('')
      await load()
    } catch (cause) {
      toast({ tone: 'error', text: errorText(cause, 'That person could not be added.') })
    } finally {
      setBusy(null)
    }
  }

  const changeRole = async (member: StaffMember, next: StaffRole) => {
    const ok = await confirm({
      title: `Make ${member.name} a ${STAFF_ROLE_LABEL[next]}?`,
      body: `${ROLE_HELP[next]} They will be signed out and need to sign in again.`,
      confirmLabel: `Make ${STAFF_ROLE_LABEL[next]}`,
    })
    if (ok) await run(member.id, () => adminApi.setStaffRole(member.id, next), `${member.name} is now a ${STAFF_ROLE_LABEL[next]}.`)
  }

  const toggleActive = async (member: StaffMember) => {
    if (member.active) {
      const ok = await confirm({
        title: `Remove ${member.name}'s staff access?`,
        body: 'They are signed out at once and their account becomes a customer account. You can restore access later with the same role.',
        confirmLabel: 'Remove access',
        danger: true,
      })
      if (ok) await run(member.id, () => adminApi.deactivateStaff(member.id), `${member.name} no longer has staff access.`)
    } else {
      await run(member.id, () => adminApi.reactivateStaff(member.id), `${member.name}'s access is restored as ${STAFF_ROLE_LABEL[member.role]}.`)
    }
  }

  return (
    <section aria-labelledby="staff-heading">
      <h2 id="staff-heading" className="text-xl font-bold uppercase tracking-tight">Staff</h2>
      <p className="mt-1 text-xs text-[#4a584a]">Who can open this page, and what they can do. Changes apply at once and are recorded in the audit log.</p>

      <form onSubmit={add} className={`mt-4 grid gap-3 p-4 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end ${cardClass}`}>
        <label className={labelClass}>
          Email
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="name@example.com" />
        </label>
        <label className={labelClass}>
          Name (for a new account)
          <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </label>
        <label className={labelClass}>
          Role
          <select value={role} onChange={(e) => setRole(e.target.value as StaffRole)} className={inputClass}>
            {STAFF_ROLES.map((r) => (
              <option key={r} value={r}>
                {STAFF_ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={busy === 'new'} className={primaryButton}>
          {busy === 'new' && <Spinner className="h-3.5 w-3.5" />} Add to staff
        </button>
        <p className="text-[11px] text-[#4a584a] sm:col-span-4">{ROLE_HELP[role]}</p>
      </form>

      {!staff ? (
        <div className="grid place-items-center py-10 text-[#4a7333]">
          <Spinner className="h-6 w-6" />
        </div>
      ) : (
        <ul className="mt-4 space-y-2">
          {staff.map((m) => {
            const self = m.id === user?.id
            return (
              <li key={m.id} className="flex flex-col gap-3 rounded-xl bg-white px-4 py-3 ring-1 ring-[#1b261b]/[0.07] md:flex-row md:items-center md:justify-between">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">
                    {m.name} {self && <span className="font-normal text-[#4a584a]">(you)</span>}
                  </p>
                  <p className="truncate text-xs text-[#4a584a]">{m.email}</p>
                  <p className="mt-1 text-[11px] text-[#4a584a]">
                    {m.active ? STAFF_ROLE_LABEL[m.role] : `Access removed (was ${STAFF_ROLE_LABEL[m.role]})`}. Two-step sign-in {m.mfaEnabled ? 'on' : 'off'}.
                  </p>
                </div>
                {self ? (
                  <p className="text-xs text-[#4a584a]">Another Super admin can change your account.</p>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    {m.active && (
                      <button disabled={busy === m.id} onClick={() => void changeRole(m, m.role === 'admin' ? 'manager' : 'admin')} className={quietButton}>
                        Make {STAFF_ROLE_LABEL[m.role === 'admin' ? 'manager' : 'admin']}
                      </button>
                    )}
                    <button disabled={busy === m.id} onClick={() => void toggleActive(m)} className={m.active ? dangerButton : quietButton}>
                      {busy === m.id && <Spinner className="h-3.5 w-3.5" />} {m.active ? 'Remove access' : 'Restore access'}
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
