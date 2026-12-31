import { useCallback, useEffect, useState } from 'react'
import { ApiClientError, api, type AdminOrderStatus, type AdminShipment, type CourierOption } from '../../lib/api'
import { formatINR } from '../../lib/currency'
import { formatDateTime } from '../../lib/dates'

const STATUS_LABELS: Record<string, string> = {
  created: 'Booking started',
  awb_assigned: 'AWB assigned',
  pickup_scheduled: 'Pickup scheduled',
  pickup_failed: 'Pickup failed',
  in_transit: 'In transit',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  exception: 'Needs attention',
  rto: 'Returning to origin',
  cancelled: 'Cancelled',
}

const formatWhen = (value: string | null) =>
  value ? formatDateTime(value) : '—'

/**
 * Courier booking for one order: rates, booking (AWB + pickup + label),
 * tracking refresh, cancellation, and moving an uncollected parcel to
 * another courier (cancel this booking, then book a new one). The API does every courier call; this
 * panel only shows what came back.
 */
export default function ShipmentPanel({
  orderNumber,
  orderStatus,
  onChanged,
}: {
  orderNumber: string
  orderStatus: AdminOrderStatus
  onChanged: () => void
}) {
  const [provider, setProvider] = useState<string | null>(null)
  const [shipment, setShipment] = useState<AdminShipment | null>(null)
  const [phone, setPhone] = useState('')
  const [hasPhone, setHasPhone] = useState(false)
  const [couriers, setCouriers] = useState<CourierOption[] | null>(null)
  const [courierId, setCourierId] = useState<number | null>(null)
  const [weight, setWeight] = useState<number | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  // Changing courier: asking to confirm, then the booking it replaced (shown in the courier list).
  const [confirmChange, setConfirmChange] = useState(false)
  const [replaced, setReplaced] = useState<{ courierName: string | null; awb: string | null; pickupFailed: boolean } | null>(null)

  const run = useCallback(async (label: string, action: () => Promise<void>) => {
    setBusy(label)
    setMessage(null)
    try {
      await action()
    } catch (cause) {
      setMessage(cause instanceof ApiClientError ? cause.message : 'The courier request failed.')
    } finally {
      setBusy(null)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    api.admin
      .shipment(orderNumber)
      .then((result) => {
        if (cancelled) return
        setProvider(result.provider)
        setShipment(result.shipment)
        setHasPhone(Boolean(result.phone))
        setPhone(result.phone ?? '')
      })
      .catch((cause) => {
        if (!cancelled) setMessage(cause instanceof ApiClientError ? cause.message : 'Shipment details could not be loaded.')
      })
    return () => {
      cancelled = true
    }
  }, [orderNumber])

  if (provider === null) return <p className="mt-6 text-xs text-[#4a584a]">{message ?? 'Loading shipment…'}</p>

  if (provider === 'manual') {
    return (
      <section className="mt-6 rounded-xl border border-[#1b261b]/10 p-4">
        <h3 className="text-xs font-bold uppercase tracking-wider">Courier</h3>
        <p className="mt-2 text-xs text-[#4a584a]">Shiprocket is not connected (SHIPPING_PROVIDER=manual). Use “Add tracking &amp; ship” in the queue.</p>
      </section>
    )
  }

  const active = shipment && shipment.status !== 'cancelled'
  const canBook = ['paid', 'packed'].includes(orderStatus) && (!active || !shipment.awb || !shipment.pickupScheduledAt)
  const canCancel = active && ['created', 'awb_assigned', 'pickup_scheduled', 'pickup_failed'].includes(shipment.status)
  // Booked with a courier who has not collected the parcel yet: it can go to another courier.
  const canChange = active && Boolean(shipment.awb) && ['awb_assigned', 'pickup_scheduled', 'pickup_failed'].includes(shipment.status) && ['paid', 'packed'].includes(orderStatus)
  const pickupFailed = active && shipment.status === 'pickup_failed'

  /** Rates for this parcel, preselecting the recommended courier (or the first other than `avoid`). */
  const fetchRates = async (avoid?: string | null) => {
    const result = await api.admin.courierRates(orderNumber)
    const others = result.couriers.filter((c) => c.courierName !== avoid)
    const recommended = others.find((c) => c.courierId === result.recommendedCourierId)
    setCouriers(result.couriers)
    setWeight(result.weightGrams)
    setCourierId((recommended ?? others[0] ?? result.couriers[0])?.courierId ?? null)
  }

  const loadRates = () => run('rates', () => fetchRates())

  /** Cancels this booking at the courier, then lists the couriers to book instead. */
  const changeCourier = () =>
    run('change', async () => {
      if (!shipment) return
      const before = { courierName: shipment.courierName, awb: shipment.awb, pickupFailed: shipment.status === 'pickup_failed' }
      setShipment((await api.admin.cancelShipment(orderNumber)).shipment)
      setConfirmChange(false)
      setReplaced(before)
      onChanged()
      await fetchRates(before.courierName)
    })

  const book = () =>
    run('book', async () => {
      try {
        const result = await api.admin.bookShipment(orderNumber, {
          ...(courierId ? { courierId } : {}),
          ...(!hasPhone || phone.trim() ? { phone: phone.trim() } : {}),
        })
        setShipment(result.shipment)
        setCouriers(null)
        setReplaced(null)
        setHasPhone(true)
        onChanged()
      } catch (cause) {
        /* A failed step records its own error on the shipment: reload it so the
           banner shows this attempt's failure, not the previous one's. */
        const fresh = await api.admin.shipment(orderNumber).catch(() => null)
        if (fresh) setShipment(fresh.shipment)
        if (!fresh?.shipment?.lastError) throw cause
      }
    })

  const sync = () =>
    run('sync', async () => {
      setShipment((await api.admin.syncShipment(orderNumber)).shipment)
      onChanged()
    })

  const cancel = () =>
    run('cancel', async () => {
      setShipment((await api.admin.cancelShipment(orderNumber)).shipment)
      onChanged()
    })

  const button = 'rounded-full px-3.5 py-2 text-[10px] font-mono font-bold uppercase tracking-wider disabled:opacity-50'

  return (
    <section className="mt-6 rounded-xl border border-[#1b261b]/10 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wider">
          Courier {provider === 'fake' && <span className="ml-1 font-mono text-[10px] text-amber-700">(test mode)</span>}
        </h3>
        {active && (
          <span className="rounded-full border border-[#1b261b]/15 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider">
            {STATUS_LABELS[shipment.status] ?? shipment.status}
          </span>
        )}
      </div>

      {active && (
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
          <dt className="text-[#4a584a]">Courier</dt><dd className="font-bold">{shipment.courierName ?? '—'}</dd>
          <dt className="text-[#4a584a]">AWB</dt><dd className="font-mono">{shipment.awb ?? '—'}</dd>
          <dt className="text-[#4a584a]">Weight</dt><dd>{shipment.weightGrams} g</dd>
          <dt className="text-[#4a584a]">Pickup</dt><dd>{formatWhen(shipment.pickupScheduledAt)}</dd>
          <dt className="text-[#4a584a]">Expected delivery</dt><dd>{formatWhen(shipment.expectedDeliveryAt)}</dd>
          {shipment.providerStatus && <><dt className="text-[#4a584a]">Courier says</dt><dd>{shipment.providerStatus}</dd></>}
          <dt className="text-[#4a584a]">Last synced</dt><dd>{formatWhen(shipment.lastSyncedAt)}</dd>
        </dl>
      )}

      {pickupFailed && (
        <p role="alert" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {shipment.courierName ?? 'The courier'} did not pick up this parcel. Change the courier to book another one, or ask Shiprocket to reschedule the pickup.
        </p>
      )}

      {active && shipment.lastError && (
        <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">Last step failed: {shipment.lastError}</p>
      )}

      {active && shipment.events.length > 0 && (
        <ol className="mt-4 max-h-48 space-y-2 overflow-y-auto border-l border-[#1b261b]/10 pl-4">
          {[...shipment.events].reverse().map((event) => (
            <li key={`${event.at}-${event.status}`} className="text-xs">
              <p className="font-bold">{event.status}{event.location ? `, ${event.location}` : ''}</p>
              <p className="text-[#4a584a]">{formatWhen(event.at)}{event.detail && event.detail !== event.status ? `: ${event.detail}` : ''}</p>
            </li>
          ))}
        </ol>
      )}

      {canBook && (
        <div className="mt-4 space-y-3 rounded-lg bg-[#f9faf7] p-3">
          {replaced && !active && (
            <p className="text-xs text-[#1b261b]">
              The {replaced.courierName ?? 'earlier'} booking{replaced.awb ? ` (AWB ${replaced.awb})` : ''} is cancelled, so its label can no longer be used. Choose another courier below.
            </p>
          )}
          {!hasPhone && (
            <label className="block text-[10px] font-mono uppercase tracking-wider text-[#4a584a]">
              Customer mobile (required by couriers)
              <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" maxLength={16} placeholder="98300 12345" className="mt-1.5 block w-full rounded-lg border border-[#1b261b]/15 bg-white px-3 py-2 text-sm normal-case tracking-normal" />
            </label>
          )}
          {couriers === null ? (
            <button onClick={loadRates} disabled={busy !== null} className={`${button} border border-[#1b261b]/20 hover:border-[#8bb56e]`}>
              {busy === 'rates' ? 'Checking…' : 'Compare courier rates'}
            </button>
          ) : couriers.length === 0 ? (
            <p className="text-xs text-rose-700">No courier services this pincode.</p>
          ) : (
            <fieldset>
              <legend className="text-[10px] font-mono uppercase tracking-wider text-[#4a584a]">Choose courier, parcel {weight} g</legend>
              <div className="mt-2 max-h-44 space-y-1.5 overflow-y-auto">
                {couriers.map((courier) => (
                  <label key={courier.courierId} className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-[#1b261b]/10 bg-white px-3 py-2 text-xs">
                    <span className="flex items-center gap-2">
                      <input type="radio" name={`courier-${orderNumber}`} checked={courierId === courier.courierId} onChange={() => setCourierId(courier.courierId)} />
                      {courier.courierName}
                      {replaced && courier.courierName === replaced.courierName && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">{replaced.pickupFailed ? 'Failed to pick up' : 'Booked before'}</span>
                      )}
                    </span>
                    <span className="text-right text-[#4a584a]">
                      <b className="text-[#1b261b]">{formatINR(courier.rate)}</b>
                      {courier.estimatedDays !== null && `, ${courier.estimatedDays}d`}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <button
            onClick={book}
            disabled={busy !== null || (!hasPhone && !phone.trim())}
            className={`${button} bg-[#4a7333] text-white hover:bg-[#3b5c29]`}
          >
            {busy === 'book' ? 'Booking…' : active ? 'Retry booking' : couriers ? 'Book selected courier' : 'Book recommended courier'}
          </button>
        </div>
      )}

      {!canBook && !active && <p className="mt-3 text-xs text-[#4a584a]">Courier booking opens once the order is paid.</p>}

      {message && <p role="alert" className="mt-3 text-xs text-rose-700">{message}</p>}

      {active && (
        <div className="mt-4 flex flex-wrap gap-2">
          {shipment.labelUrl && <a href={shipment.labelUrl} target="_blank" rel="noreferrer" className={`${button} bg-[#1b261b] text-white hover:bg-[#4a7333]`}>Download label</a>}
          {shipment.trackingUrl && <a href={shipment.trackingUrl} target="_blank" rel="noreferrer" className={`${button} border border-[#1b261b]/20`}>Courier tracking</a>}
          {shipment.awb && <button onClick={sync} disabled={busy !== null} className={`${button} border border-[#1b261b]/20 hover:border-[#8bb56e]`}>{busy === 'sync' ? 'Syncing…' : 'Refresh tracking'}</button>}
          {canChange && !confirmChange && (
            <button onClick={() => setConfirmChange(true)} disabled={busy !== null} className={`${button} ${pickupFailed ? 'bg-[#4a7333] text-white hover:bg-[#3b5c29]' : 'border border-[#1b261b]/20 hover:border-[#8bb56e]'}`}>
              Change courier
            </button>
          )}
          {canCancel && !confirmChange && <button onClick={cancel} disabled={busy !== null} className={`${button} border border-rose-200 text-rose-700 hover:bg-rose-50`}>{busy === 'cancel' ? 'Cancelling…' : 'Cancel shipment'}</button>}
        </div>
      )}

      {active && canChange && confirmChange && (
        <div className="mt-4 rounded-lg border border-[#1b261b]/10 bg-[#f9faf7] p-3 text-xs">
          <p className="text-[#1b261b]">
            This cancels the {shipment.courierName ?? 'current'} booking{shipment.awb ? ` (AWB ${shipment.awb})` : ''} at Shiprocket, so its label can no longer be used. You then choose another courier and print a new label.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={changeCourier} disabled={busy !== null} className={`${button} bg-[#4a7333] text-white hover:bg-[#3b5c29]`}>
              {busy === 'change' ? 'Cancelling booking…' : 'Cancel it and choose another'}
            </button>
            <button onClick={() => setConfirmChange(false)} disabled={busy !== null} className={`${button} border border-[#1b261b]/20`}>
              Keep this courier
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
