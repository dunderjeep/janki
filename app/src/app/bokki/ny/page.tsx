import type { Metadata } from 'next'
import { auth } from '@/auth'
import { db } from '@/db'
import { DEFAULT_CHART, ensureChart } from '@/lib/bokki/chart'
import { osloToday } from '@/lib/bokki/reports'
import { VoucherForm, type VoucherPrefill } from '@/components/bokki/VoucherForm'

export const metadata: Metadata = { title: 'New voucher · Bokki' }

const ISO = /^\d{4}-\d{2}-\d{2}$/

/** ?date&amount&account&mva&counterparty&description start the form from a bill (Next → Bills → Paid). */
function prefillOf(q: Record<string, string | string[] | undefined>): VoucherPrefill | undefined {
  const one = (k: string) => { const v = q[k]; return (Array.isArray(v) ? v[0] : v)?.slice(0, 300) || undefined }
  const p: VoucherPrefill = {
    postedOn: ISO.test(one('date') ?? '') ? one('date') : undefined,
    amount: /^[\d ,.]+$/.test(one('amount') ?? '') ? one('amount') : undefined,
    accountCode: /^\d{4}$/.test(one('account') ?? '') ? one('account') : undefined,
    mvaRate: ['0', '12', '15', '25'].includes(one('mva') ?? '') ? one('mva') : undefined,
    counterparty: one('counterparty'),
    description: one('description'),
  }
  return Object.values(p).some(Boolean) ? p : undefined
}

export default async function NewVoucherPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const prefill = prefillOf(await searchParams)
  const session = await auth()
  const uid = session!.user.id
  const chart = [...(await db.transaction((tx) => ensureChart(tx, uid))).values()].sort((a, b) =>
    a.code.localeCompare(b.code),
  )
  const hints = new Map(DEFAULT_CHART.map((a) => [a.code, a.hint]))
  const option = (a: (typeof chart)[number]) => ({ code: a.code, name: a.name, nameEn: a.nameEn, hint: hints.get(a.code) })

  return (
    <div className="max-w-3xl">
      <VoucherForm
        today={osloToday()}
        expenseAccounts={chart.filter((a) => a.type === 'expense').map(option)}
        incomeAccounts={chart.filter((a) => a.type === 'income').map(option)}
        accountNames={Object.fromEntries(chart.map((a) => [a.code, `${a.nameEn} (${a.name})`]))}
        prefill={prefill}
      />
    </div>
  )
}
