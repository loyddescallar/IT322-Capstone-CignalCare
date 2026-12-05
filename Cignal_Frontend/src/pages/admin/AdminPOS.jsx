import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCircle2, Copy, X } from 'lucide-react';
import customerApi from '../../api/customerApi';
import axiosClient from '../../api/axiosClient';
import SalesDateFilter from '../../components/admin/SalesDateFilter';
import ServicePaymentTerminal from '../../components/admin/ServicePaymentTerminal';
import { dateBounds, manilaDayKey, isInManilaRange, isCompletedSale, isPosSale, salesSummary, subscriberLifecycle, transactionDate } from '../../utils/adminBusinessRules';

const PAYMENT_METHODS = ['Cash', 'GCash'];
const E_WALLET_ACCOUNTS = {
  GCash: { name: 'Descallar Satellite Services', number: '09755718056' },
};
const MANILA_TIME_ZONE = 'Asia/Manila';

export default function AdminPOS() {
  const [customers, setCustomers] = useState([]);
  const [plans, setPlans] = useState([]);
  const [history, setHistory] = useState([]);
  const [serviceSummary, setServiceSummary] = useState({ transactions: 0, revenue: 0 });
  const [serviceRefreshKey, setServiceRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState('Today');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [ccaQ, setCcaQ] = useState('');
  const [found, setFound] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [plan, setPlan] = useState(null);
  const [payMethod, setPayMethod] = useState('Cash');
  const [cashTendered, setCash] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [equipmentConfirmed, setEquipmentConfirmed] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [success, setSuccess] = useState(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  // Persist only the operation key and a fingerprint of form inputs in this tab.
  // An uncertain network result must NEVER trigger a new transaction identity.
  const pendingPosAttempt = useRef(null);
  const PENDING_POS_KEY = 'cignalcare_pos_pending_v1';

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      try {
        const [customerResponse, plansResponse, historyResponse] = await Promise.all([
          customerApi.getCustomers(),
          axiosClient.get('/load/plans'),
          axiosClient.get('/load/prepaid-transactions', { params: { source: 'pos' } }),
        ]);
        if (!active) return;
        setCustomers(customerResponse.data?.customers || []);
        setPlans((plansResponse.data?.plans || []).filter((item) => item.status === 'active'));
        setHistory(historyResponse.data?.transactions || []);
      } catch (requestError) {
        console.error('LOAD POS DATA ERROR:', requestError);
        if (active) setError('Unable to load prepaid load transaction data. Refresh the page before processing a load.');
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, []);

  const today = manilaDayKey(new Date());
  const todayLoads = useMemo(
    () => history.filter((item) => isCompletedSale(item) && isPosSale(item) && manilaDayKey(transactionDate(item)) === today),
    [history, today]
  );
  const { from, to } = dateBounds(period, fromDate, toDate);
  const displayedHistory = useMemo(
    () => history.filter((item) => isCompletedSale(item) && isPosSale(item) && isInManilaRange(transactionDate(item), from, to) && !(period === 'Custom Range' && (!from || !to || from > to))),
    [history, from, to, period]
  );
  const summary = useMemo(() => salesSummary(displayedHistory), [displayedHistory]);
  useEffect(() => {
    let active = true;
    if (period === 'Custom Range' && (!from || !to || from > to)) {
      setServiceSummary({ transactions: 0, revenue: 0 });
      return () => { active = false; };
    }
    axiosClient.get('/service-payments', { params: { from, to, page: 1, pageSize: 1 } })
      .then(({ data }) => { if (active) setServiceSummary(data?.summary || { transactions: 0, revenue: 0 }); })
      .catch(() => { if (active) setServiceSummary({ transactions: 0, revenue: 0 }); });
    return () => { active = false; };
  }, [from, to, period, serviceRefreshKey]);
  const eWalletAccount = E_WALLET_ACCOUNTS[payMethod] || null;
  const isNonCash = payMethod !== 'Cash';
  const change = cashTendered && plan
    ? Math.max(0, Number(cashTendered) - Number(plan.amount))
    : 0;

  const handleSearch = (event) => {
    event.preventDefault();
    const query = ccaQ.trim();
    if (!query) return;

    const subscriber = customers.find(
      (item) => item.accountNumber === query || item.ccaNumber === query
    );
    setFound(subscriber || null);
    setEquipmentConfirmed(false);
    setNotFound(!subscriber);
    setPlan(null);
    setPaymentReference('');
    setSuccess(null);
    setError('');
  };

  const copyText = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(''), 2000);
    } catch {
      setError('Unable to copy automatically. Please copy the value manually.');
    }
  };

  const handleProcess = async () => {
    if (!found || !plan || processing) return;
    if (subscriberLifecycle(found.lastLoadDate) === 'At Risk' && !equipmentConfirmed) {
      setError('This subscriber has not reloaded for at least 120 days. Check that the receiver and signal work, then confirm the equipment check before payment.');
      return;
    }

    if (
      payMethod === 'Cash' &&
      (!cashTendered || Number(cashTendered) < Number(plan.amount))
    ) {
      setError('Enter a cash amount equal to or greater than the selected plan.');
      return;
    }

    if (isNonCash && !paymentReference.trim()) {
      setError(`Enter the ${payMethod} payment/reference number after confirming that payment was received.`);
      return;
    }

    const signature = JSON.stringify([
      found.accountNumber, String(plan.id), String(plan.amount),
      payMethod, paymentReference.trim(), String(cashTendered),
    ]);
    let previous = pendingPosAttempt.current;
    try { previous ||= JSON.parse(sessionStorage.getItem(PENDING_POS_KEY) || 'null'); }
    catch { previous = null; }
    if (previous && previous.signature !== signature) {
      setError('A previous prepaid load request has an uncertain result. Verify it in Transactions and clear it before processing different details.');
      return;
    }
    const attempt = previous || { signature, key: window.crypto.randomUUID() };
    pendingPosAttempt.current = attempt;
    sessionStorage.setItem(PENDING_POS_KEY, JSON.stringify(attempt));

    setProcessing(true);
    setError('');
    setSuccess(null);

    try {
      const referenceNote = isNonCash
        ? ` · External payment ref ${paymentReference.trim()}`
        : '';

      await axiosClient.post('/load', {
        accountNumber: found.accountNumber,
        planId: plan.id,
        loadAmount: plan.amount,
        paymentMethod: payMethod,
        equipmentCheckConfirmed: equipmentConfirmed,
        description: `Prepaid Load — ${plan.plan_name} via ${payMethod}${referenceNote}`,
      }, { headers: { 'Idempotency-Key': attempt.key } });

      sessionStorage.removeItem(PENDING_POS_KEY);
      pendingPosAttempt.current = null;
      setSuccess({
        subscriber: found.accountName,
        plan: plan.plan_name,
        amount: plan.amount,
      });
      setFound(null);
      setEquipmentConfirmed(false);
      setPlan(null);
      setCcaQ('');
      setNotFound(false);
      setCash('');
      setPaymentReference('');

      // Refresh failure does not turn a successfully committed load into an error.
      try {
        const historyResponse = await axiosClient.get('/load/prepaid-transactions', { params: { source: 'pos' } });
        setHistory(historyResponse.data?.transactions || []);
      } catch (refreshError) {
        console.warn('POS history refresh failed after confirmed completion', refreshError);
      }
    } catch (requestError) {
      console.error('PROCESS POS LOAD ERROR:', requestError);
      const code = requestError.response?.status;
      if ([400, 404, 409, 422].includes(code)) {
        // These responses definitively reject the operation; a corrected sale
        // must use a new request identity.
        sessionStorage.removeItem(PENDING_POS_KEY);
        pendingPosAttempt.current = null;
      }
      setError(!code || code >= 500
        ? 'Transaction result not confirmed. Check the history and retry ONLY the same details with the same request ID.'
        : (requestError.response?.data?.error || 'Unable to process this load transaction.'));
    } finally {
      setProcessing(false);
    }
  };

  const canProcess = Boolean(found && plan) && !processing &&
    (subscriberLifecycle(found?.lastLoadDate) !== 'At Risk' || equipmentConfirmed) && (
    payMethod === 'Cash'
      ? Boolean(cashTendered) && Number(cashTendered) >= Number(plan.amount)
      : Boolean(paymentReference.trim())
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-gray-800">Prepaid Load Transaction Management</h1>
        <p className="mt-0.5 text-xs text-gray-500">Process verified prepaid load transactions for subscribers.</p>
      </div>

      <SalesDateFilter period={period} setPeriod={setPeriod} from={fromDate} setFrom={setFromDate} to={toDate} setTo={setToDate} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          { label: 'Prepaid + Service Collections', value: loading ? '...' : `₱${(summary.sales + Number(serviceSummary.revenue || 0)).toLocaleString()}`, color: 'text-gray-800' },
          { label: 'Service Revenue', value: loading ? '...' : `₱${Number(serviceSummary.revenue || 0).toLocaleString()}`, color: 'text-purple-700' },
          { label: 'Prepaid Gross Profit', value: loading ? '...' : `₱${summary.grossProfit.toLocaleString()}`, color: 'text-green-600' },
          { label: 'Transactions', value: loading ? '...' : summary.transactions + Number(serviceSummary.transactions || 0), color: 'text-blue-600' },
          { label: 'Available Plans', value: loading ? '...' : plans.length, color: 'text-[#cc0000]' },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm">
            <p className="mb-2 text-xs text-gray-500">{stat.label}</p>
            <p className={`text-2xl font-bold ${stat.color}`}>{stat.value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-4 rounded-xl border border-gray-100 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-gray-700">Load Terminal</h2>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3">
              <X size={14} className="mt-0.5 shrink-0 text-red-600" />
              <div>
                <p className="text-xs font-semibold leading-5 text-red-700">{error}</p>
                <button type="button" className="mt-2 text-xs font-semibold text-red-800 underline"
                  onClick={() => {
                    if (window.confirm('Only clear the pending request after verifying the transaction did NOT already complete. Continue?')) {
                      sessionStorage.removeItem(PENDING_POS_KEY);
                      pendingPosAttempt.current = null;
                      setError('');
                    }
                  }}>Clear pending request after verification</button>
              </div>
            </div>
          )}

          {success && (
            <div className="flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 p-3">
              <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-green-600" />
              <div>
                <p className="text-xs font-semibold text-green-700">Load recorded successfully.</p>
                <p className="mt-0.5 text-xs text-green-600">
                  {success.subscriber} — {success.plan} (₱{Number(success.amount).toLocaleString()})
                </p>
              </div>
            </div>
          )}

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500">Step 1 — Find Subscriber</p>
            <form onSubmit={handleSearch} className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={ccaQ}
                onChange={(event) => {
                  setCcaQ(event.target.value);
                  setNotFound(false);
                  setFound(null);
                  setEquipmentConfirmed(false);
                }}
                placeholder="Account No. or CCA No."
                className="min-w-0 flex-1 rounded-xl border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-[#cc0000]"
              />
              <button type="submit" className="w-full rounded-xl bg-[#cc0000] px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-700 sm:w-auto">Search</button>
            </form>
            {notFound && <p className="mt-1.5 text-xs text-red-600">No subscriber found for “{ccaQ}”.</p>}
            {found && ['At Risk', 'Inactive', 'No Load Yet'].includes(subscriberLifecycle(found.lastLoadDate)) && (
              <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800" role="status">
                {subscriberLifecycle(found.lastLoadDate) === 'No Load Yet'
                  ? 'This subscriber has no completed reload on record. Verify the account details before processing.'
                  : subscriberLifecycle(found.lastLoadDate) === 'At Risk'
                    ? 'At Risk: No completed load for 120+ days. Verify the receiver powers on, connections are secure, and TV/signal status is working BEFORE accepting payment.'
                    : `Subscriber is ${subscriberLifecycle(found.lastLoadDate)}. Verify the account details before accepting payment.`}
              </div>
            )}
            {found && subscriberLifecycle(found.lastLoadDate) === 'At Risk' && (
              <label className="mt-2 flex cursor-pointer items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
                <input type="checkbox" checked={equipmentConfirmed} onChange={(event) => setEquipmentConfirmed(event.target.checked)} className="mt-0.5 h-4 w-4 accent-[#cc0000]" />
                <span>I have checked the receiver, power, cables and TV/signal status. The equipment is working and the subscriber may proceed with a reload.</span>
              </label>
            )}
            {found && (
              <div className="mt-2 rounded-xl border border-green-100 bg-green-50 px-3 py-2">
                <p className="text-xs font-semibold text-green-700">✓ {found.accountName}</p>
                <p className="font-mono text-xs text-green-600">{found.accountNumber} · {found.location}</p>
              </div>
            )}
          </div>

          {found && (
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500">Step 2 — Select Plan</p>
              <div className="grid max-h-52 grid-cols-2 gap-2 overflow-y-auto">
                {plans.length === 0 ? (
                  <p className="col-span-2 py-4 text-center text-xs text-gray-400">No active plans.</p>
                ) : plans.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setPlan(item);
                      setError('');
                      setSuccess(null);
                    }}
                    className={`rounded-xl border p-2.5 text-left transition-colors ${plan?.id === item.id ? 'border-[#cc0000] bg-red-50' : 'border-gray-200 hover:border-red-300'}`}
                  >
                    <p className="text-xs font-bold text-gray-800">{item.plan_name}</p>
                    <p className="text-xs font-semibold text-slate-900">₱{Number(item.amount).toLocaleString()}</p>
                    <p className="text-xs text-gray-400">30 days · {item.hd_channels}HD/{item.sd_channels}SD</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {found && plan && (
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500">Step 3 — Payment Method</p>
              <div className="flex flex-wrap gap-2">
                {PAYMENT_METHODS.map((method) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => {
                      setPayMethod(method);
                      setCash('');
                      setPaymentReference('');
                      setError('');
                    }}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${payMethod === method ? 'border-[#cc0000] bg-[#cc0000] text-white' : 'border-gray-200 text-gray-600 hover:border-red-300'}`}
                  >
                    {method}
                  </button>
                ))}
              </div>

              {payMethod === 'Cash' ? (
                <div className="mt-3">
                  <label className="mb-1 block text-xs font-bold uppercase tracking-wide text-gray-500">Amount Tendered</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={cashTendered}
                    onChange={(event) => setCash(event.target.value)}
                    placeholder={`₱${Number(plan.amount).toLocaleString()}`}
                    className="w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-[#cc0000]"
                  />
                  {cashTendered && Number(cashTendered) >= Number(plan.amount) && <p className="mt-1 text-xs font-semibold text-green-600">Change: ₱{change.toLocaleString()}</p>}
                  {cashTendered && Number(cashTendered) < Number(plan.amount) && <p className="mt-1 text-xs text-red-600">Short by ₱{(Number(plan.amount) - Number(cashTendered)).toLocaleString()}</p>}
                </div>
              ) : (
                <div className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  {eWalletAccount && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-slate-700">Merchant account details</p>
                      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                        <div>
                          <p className="text-xs text-slate-500">{eWalletAccount.name}</p>
                          <p className="font-mono text-sm font-bold text-slate-800">{eWalletAccount.number}</p>
                        </div>
                        <button type="button" onClick={() => copyText(eWalletAccount.number, 'number')} className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white">
                          {copied === 'number' ? <Check size={12} /> : <Copy size={12} />}
                          {copied === 'number' ? 'Copied' : 'Copy Number'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-500">Payment / Reference Number *</label>
                    <input
                      type="text"
                      value={paymentReference}
                      onChange={(event) => setPaymentReference(event.target.value)}
                      placeholder={`Enter the verified ${payMethod} reference`}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#cc0000]"
                    />
                  </div>
                  <p className="text-xs leading-5 text-slate-500">This prepaid load transaction screen does not validate external wallet/bank payments automatically. Process the load only after staff verifies that payment was actually received.</p>
                </div>
              )}
            </div>
          )}

          {found && plan && (
            <div className="space-y-1.5 border-t border-gray-100 pt-3">
              {[
                { label: 'Subscriber', value: found.accountName },
                { label: 'Plan', value: plan.plan_name },
                { label: 'Amount', value: `₱${Number(plan.amount).toLocaleString()}` },
                { label: 'Payment', value: payMethod },
              ].map((field) => (
                <div key={field.label} className="flex justify-between gap-3 text-xs">
                  <span className="text-gray-500">{field.label}</span>
                  <span className={`text-right font-semibold ${field.label === 'Amount' ? 'text-slate-900' : 'text-gray-800'}`}>{field.value}</span>
                </div>
              ))}
              <button
                type="button"
                onClick={handleProcess}
                disabled={!canProcess}
                className="mt-2 w-full rounded-xl bg-[#cc0000] py-3 text-xs font-bold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {processing ? 'Processing...' : isNonCash ? `Confirm Payment Received & Process ₱${Number(plan.amount).toLocaleString()} Load` : `Process ₱${Number(plan.amount).toLocaleString()} Load`}
              </button>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-gray-100 bg-white shadow-sm">
          <div className="border-b border-gray-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-gray-700">Recent Transactions — Today Only</h2>
            <p className="mt-1 text-xs text-gray-400">{todayLoads.length} completed prepaid load(s) today in Manila time. Older records remain in sales history.</p>
          </div>
          <div className="max-h-[460px] divide-y divide-gray-50 overflow-y-auto">
            {loading ? (
              <div className="py-8 text-center text-xs text-gray-400">Loading...</div>
            ) : todayLoads.length === 0 ? (
              <div className="py-8 text-center text-xs text-gray-400">No transactions.</div>
            ) : todayLoads.slice(0, 25).map((item, index) => (
              <div key={item.id || index} className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-gray-50">
                <div>
                  <p className="text-xs font-semibold text-gray-800">{item.account_number}</p>
                  <p className="mt-0.5 text-xs text-gray-400">{item.plan_name || 'Prepaid Load'} · {item.payment_method}</p>
                  <p className="mt-0.5 text-xs text-gray-400">{new Date(transactionDate(item)).toLocaleDateString('en-PH', { timeZone: MANILA_TIME_ZONE })}</p>
                </div>
                <p className="text-sm font-bold text-slate-900">₱{Number(item.amount || 0).toLocaleString()}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
      <ServicePaymentTerminal customers={customers} onPaymentRecorded={() => setServiceRefreshKey(key => key + 1)} />
      <section className="rounded-xl border border-gray-100 bg-white shadow-sm">
        <div className="border-b border-gray-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-gray-700">Prepaid Load Transaction History — {period}</h2>
          <p className="mt-1 text-xs text-gray-500">Completed prepaid load transactions within the selected date range ({displayedHistory.length} records).</p>
        </div>
        <div className="max-h-80 overflow-auto">
          <table className="w-full min-w-[650px] text-left text-xs">
            <thead className="sticky top-0 bg-gray-50"><tr>{['Date', 'Account Number', 'Plan', 'Payment', 'Amount'].map(title => <th key={title} className="px-4 py-2.5 font-semibold text-gray-600">{title}</th>)}</tr></thead>
            <tbody>{displayedHistory.map((item, index) => <tr key={item.id || index} className="border-t border-gray-100">
              <td className="px-4 py-2">{new Date(transactionDate(item)).toLocaleString('en-PH', { timeZone: MANILA_TIME_ZONE })}</td>
              <td className="px-4 py-2 font-mono">{item.account_number}</td>
              <td className="px-4 py-2">{item.plan_name || 'Prepaid Load'}</td>
              <td className="px-4 py-2">{item.payment_method}</td>
              <td className="px-4 py-2 font-semibold">₱{Number(item.amount || 0).toLocaleString()}</td>
            </tr>)}{!loading && !displayedHistory.length && <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-400">No completed prepaid load transactions found for this period.</td></tr>}</tbody>
          </table>
        </div>
      </section>
    </div>
  );
}