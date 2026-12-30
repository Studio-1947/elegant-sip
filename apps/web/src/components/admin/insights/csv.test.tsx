import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { InsightsCustomers, InsightsSources, ProductInsight } from './api'

const downloads = vi.hoisted(() => ({ downloadCsv: vi.fn() }))
vi.mock('../../../lib/adminApi', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../lib/adminApi')>()), downloadCsv: downloads.downloadCsv }))

/* Signed in as a Super admin unless a test says otherwise. */
const auth = vi.hoisted(() => ({ role: 'admin' as 'admin' | 'manager' }))
vi.mock('../../AuthContext', () => ({ useAuth: () => ({ user: { role: auth.role } }) }))

import { csvFilename, dailySourcesTable, productsTable, topCustomersTable, type CsvTable } from './csv'
import { CsvButton } from './ui'

const period = { from: '2026-10-01', to: '2026-12-29' }

beforeEach(() => {
  auth.role = 'admin'
  downloads.downloadCsv.mockReset()
})

describe('csvFilename', () => {
  it('names the table and the period', () => {
    expect(csvFilename('states', period)).toBe('elegant-sip-insights-states-2026-10-01-to-2026-12-29.csv')
  })

  it('adds each active filter in a file-safe form', () => {
    expect(csvFilename('teas', { ...period, category: 'Black Tea', source: 'instagram.com', state: 'Jammu & Kashmir' })).toBe(
      'elegant-sip-insights-teas-2026-10-01-to-2026-12-29-black-tea-instagram-com-jammu-kashmir.csv',
    )
  })
})

describe('table builders', () => {
  it('writes money in rupees with two decimals and keeps blanks blank', () => {
    const tea: ProductInsight = {
      slug: 'margaret',
      name: 'Margaret’s Hope',
      imageSrc: '',
      category: 'Black Tea',
      state: 'on-sale',
      inCatalogue: true,
      units: 3,
      revenue: 123_450,
      orders: 2,
      previousUnits: 0,
      previousRevenue: 0,
      momentum: 'small-base',
      changePercent: null,
      stock: 12,
      soldLast30: 0,
      daysLeft: null,
      soldOutPacks: 0,
      variants: [],
    }
    const table = productsTable([tea])
    expect(table.rows).toEqual([['Margaret’s Hope', 'Black Tea', 'On sale', '1234.50', 3, 2, 0, '0.00', null, 'Small base', 12, 0, null, 0]])
    expect(table.rows[0]).toHaveLength(table.header.length)
  })

  it('lays daily figures by source out one row per day and source', () => {
    const data = {
      daily: {
        days: ['2026-12-01', '2026-12-02'],
        series: [
          { key: 'instagram', label: 'Instagram', orders: [1, 0], revenue: [50_000, 0] },
          { key: '__other', label: 'Everything else', orders: [2, 3], revenue: [80_000, 99_900] },
        ],
      },
    } as InsightsSources
    expect(dailySourcesTable(data).rows).toEqual([
      ['2026-12-01', 'Instagram', 1, '500.00'],
      ['2026-12-01', 'Everything else', 2, '800.00'],
      ['2026-12-02', 'Instagram', 0, '0.00'],
      ['2026-12-02', 'Everything else', 3, '999.00'],
    ])
  })

  it('passes contacts through exactly as the API sent them', () => {
    const data = {
      topCustomers: [{ name: 'Asha', email: 'a•••@example.com', phone: null, state: 'Sikkim', account: false, orders: 1, revenue: 65_000, ordersEver: 1, firstOrderDay: '2026-12-01', lastOrderDay: '2026-12-01' }],
    } as unknown as InsightsCustomers
    expect(topCustomersTable(data).rows[0]).toEqual(['Asha', 'a•••@example.com', null, 'Sikkim', 'As a guest', 1, '650.00', 1, '2026-12-01', '2026-12-01'])
  })
})

describe('CsvButton', () => {
  const table: CsvTable = { name: 'states', header: ['State', 'Orders'], rows: [['Sikkim', 4]] }

  it('saves the table for a Super admin', () => {
    render(<CsvButton what="states" table={table} filters={period} />)
    fireEvent.click(screen.getByRole('button', { name: 'Download states as CSV' }))
    expect(downloads.downloadCsv).toHaveBeenCalledWith('elegant-sip-insights-states-2026-10-01-to-2026-12-29.csv', ['State', 'Orders'], [['Sikkim', 4]])
  })

  it('is not shown to a manager, who may not export data', () => {
    auth.role = 'manager'
    render(<CsvButton what="states" table={table} filters={period} />)
    expect(screen.queryByRole('button', { name: /CSV/ })).toBeNull()
  })

  it('is disabled when the table is empty', () => {
    render(<CsvButton what="states" table={{ ...table, rows: [] }} filters={period} />)
    expect((screen.getByRole('button', { name: 'Download states as CSV' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
