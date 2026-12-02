import { timeLabel, activityText, documentRef } from '../../lib/inventoryFormat';
import usePageLoad from '../../hooks/usePageLoad';
import React, { useState, useCallback } from 'react';
import { Package, AlertTriangle, XCircle, Inbox, Truck, RefreshCw, BookOpen, Activity } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import PageHeader from '../../components/layout/PageHeader';
import KPICard from '../../components/ui/KPICard';
import Badge from '../../components/ui/Badge';
import api from '../../lib/api';
import useRealtimeSync from '../../hooks/useRealtimeSync';
import { useNavigate, Link } from 'react-router-dom';
import useAuthStore from '../../store/authStore';

export default function DashboardPage() {
  const [kpis, setKpis] = useState(null);
  const [recentActivity, setRecentActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [showLowStockBanner, setShowLowStockBanner] = useState(true);
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const isManager = user?.role === 'manager';

  const load = useCallback(async (signal) => {
    try {
      const [kpisRes, ledgerRes] = await Promise.all([
        api.get('/dashboard', { signal }),
        isManager ? api.get('/ledger?limit=10', { signal }) : Promise.resolve({ data: { data: [] } })
      ]);

      setKpis(kpisRes.data.data);
      setRecentActivity(ledgerRes.data.data || []);
      setError(null);
    } catch (err) {
      if (signal.aborted) return;
      setError(err.message || 'Failed to load dashboard data');
    } finally {
      if (!signal.aborted) setLoading(false);
      if (!signal.aborted) setRefreshing(false);
    }
  }, [isManager]);

  const fetchData = usePageLoad(load);
  useRealtimeSync(['products', 'stock_levels', 'receipts', 'deliveries', 'adjustments'], fetchData, isManager ? 15000 : 0);

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="relative">
          <div className="w-16 h-16 border-4 border-white/10 border-t-brand-primary rounded-full animate-spin"></div>
          <div className="w-16 h-16 border-4 border-transparent border-t-brand-secondary rounded-full animate-spin absolute inset-0 mix-blend-screen" style={{ animationDirection: 'reverse', animationDuration: '1.5s' }}></div>
        </div>
      </div>
    );
  }

  if (error) return <div role="alert" className="p-6">{error} <button onClick={() => { setRefreshing(true); fetchData(); }}>Retry</button></div>;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader 
        title={<span className="text-gradient">Dashboard</span>}
        subtitle="Overview of your inventory and warehouse activities"
        action={
          <div className="flex items-center gap-4">
            <span className="text-xs text-text-secondary flex items-center gap-2 bg-white/5 px-3 py-1.5 rounded-full border border-white/10 shadow-inner">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              Live Sync
            </span>
            <button 
              onClick={fetchData}
              className="min-h-11 min-w-11 grid place-items-center text-text-secondary hover:text-white glass-button"
              title="Refresh"
              disabled={refreshing}
            >
              <RefreshCw className={`w-5 h-5 ${refreshing ? 'animate-spin text-brand-primary' : ''}`} />
            </button>
          </div>
        }
      />

      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
        <AnimatePresence>
          {showLowStockBanner && kpis?.low_stock_items > 0 && (
            <motion.div 
              initial={{ opacity: 0, height: 0, mb: 0 }}
              animate={{ opacity: 1, height: 'auto', mb: 24 }}
              exit={{ opacity: 0, height: 0, mb: 0, overflow: 'hidden' }}
              className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex items-center justify-between shadow-lg backdrop-blur-md"
            >
              <div className="flex items-center gap-4">
                <div className="p-2 bg-amber-500/20 rounded-xl">
                  <AlertTriangle className="w-6 h-6 text-amber-500" />
                </div>
                <p className="text-sm font-medium text-amber-200">
                  <strong className="text-amber-400 text-lg mr-2">{kpis.low_stock_items}</strong> 
                  products are below their reorder threshold.
                  <button 
                    onClick={() => navigate('/products?filter=low_stock')}
                    className="ml-3 text-amber-400 hover:text-amber-300 underline underline-offset-4 decoration-amber-500/30 hover:decoration-amber-400 transition-colors"
                  >
                    View Low Stock Items &rarr;
                  </button>
                </p>
              </div>
              <button 
                aria-label="Dismiss low-stock alert" onClick={() => setShowLowStockBanner(false)}
                className="min-h-11 min-w-11 grid place-items-center text-amber-400 hover:text-amber-400 hover:bg-amber-500/10 rounded-xl transition-colors"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3 lg:grid-cols-5 min-[360px]:max-lg:[&>*:first-child]:col-span-2">
          <KPICard
            title="Total Products"
            value={kpis?.total_products || 0}
            icon={Package}
            delay={0.1}
            onClick={() => navigate('/products')}
          />
          <KPICard
            title="Low Stock"
            value={kpis?.low_stock_items || 0}
            icon={AlertTriangle}
            alertType={kpis?.low_stock_items > 0 ? "warning" : undefined}
            delay={0.2}
            onClick={() => navigate('/products?filter=low_stock')}
          />
          <KPICard
            title="Out of Stock"
            value={kpis?.out_of_stock_items || 0}
            icon={XCircle}
            alertType={kpis?.out_of_stock_items > 0 ? "danger" : undefined}
            delay={0.3}
            onClick={() => navigate('/products?filter=out_of_stock')}
          />
          <KPICard
            subtitle="Draft, waiting or ready" title="Pending Receipts"
            value={kpis?.pending_receipts || 0}
            icon={Inbox}
            delay={0.4}
            onClick={() => navigate('/receipts?status=pending')}
          />
          <KPICard
            subtitle="Draft, waiting or ready" title="Pending Deliveries"
            value={kpis?.pending_deliveries || 0}
            icon={Truck}
            delay={0.5}
            onClick={() => navigate('/deliveries?status=pending')}
          />
        </div>

        {isManager && <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.6 }}
          className="glass-card flex flex-col min-h-[320px]"
        >
          <div className="px-6 py-5 border-b border-white/10 flex justify-between items-center bg-white/[0.025]">
            <h2 className="text-lg font-heading font-semibold text-white flex items-center gap-2">
              <Activity className="w-5 h-5 text-brand-primary" />
              Recent Activity
            </h2>
          </div>
          
          <div className="overflow-x-auto flex-1 p-2">
            {recentActivity.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full py-16 text-center">
                <div className="w-20 h-20 rounded-full bg-white/5 border border-white/10 flex items-center justify-center mb-6 shadow-inner">
                  <BookOpen className="w-10 h-10 text-brand-primary/50" />
                </div>
                <h3 className="text-white font-medium text-lg mb-2">No recent activity</h3>
                <p className="text-text-secondary text-sm max-w-sm leading-relaxed">
                  Movements, receipts, and deliveries will appear here once recorded.
                </p>
              </div>
            ) : (
              <>
              <ul aria-label="Recent activity" className="divide-y divide-white/10 md:hidden">
                {recentActivity.map(act => {
                  const ref = documentRef(act.details);
                  return <li key={act._id} className="space-y-2 p-3 [overflow-wrap:anywhere]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge status={act.actionType} />
                      <time className="text-xs text-text-secondary" dateTime={act.timestamp}>{timeLabel(act.timestamp)}</time>
                    </div>
                    <p className="font-medium">{activityText(act)}</p>
                    <p className="text-sm text-text-secondary">{[act.movement?.warehouse, act.performedBy?.email || 'System'].filter(Boolean).join(' · ')}</p>
                    {ref && <Link className="inline-flex min-h-11 items-center underline" to={ref.path}>Reference {ref.label}</Link>}
                  </li>;
                })}
              </ul>
              <table className="hidden md:table w-full text-sm text-left border-separate border-spacing-y-2">
                <thead className="text-xs text-text-secondary uppercase tracking-wider">
                  <tr>
                    <th className="px-6 py-4 font-semibold">Date</th>
                    <th className="px-6 py-4 font-semibold">Type</th>
                    <th className="px-6 py-4 font-semibold">Reference</th>
                    <th className="px-6 py-4 font-semibold">Activity</th>
                    <th className="px-6 py-4 font-semibold">Warehouse</th>
                    <th className="px-6 py-4 font-semibold">User</th>
                  </tr>
                </thead>
                <tbody>
                  {recentActivity.map((act, idx) => (
                    <motion.tr 
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: 0.7 + (idx * 0.05) }}
                      key={act._id} 
                      className="bg-white/5 hover:bg-white/10 transition-colors group"
                    >
                      <td className="px-6 py-4 whitespace-nowrap text-text-secondary rounded-l-xl group-hover:text-white transition-colors">
                        {timeLabel(act.timestamp)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <Badge status={act.actionType} />
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap font-mono text-white/80 group-hover:text-white">
                        {documentRef(act.details) ? <Link className="underline" to={documentRef(act.details).path}>{documentRef(act.details).label}</Link> : '—'}
                      </td>
                      <td className="px-6 py-4">
                        <div className="font-medium text-white group-hover:text-brand-primary transition-colors">{activityText(act)}</div>
                        <div className="text-xs text-text-secondary font-mono mt-1"></div>
                      </td>
                      <td className="px-6 py-4 text-white">
                        <span className="px-2.5 py-1 bg-white/10 rounded-lg text-xs font-medium border border-white/5">
                          {act.movement?.warehouse || '—'}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-text-secondary rounded-r-xl">
                        {act.performedBy?.email || 'System'}
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
              </>
            )}
          </div>
        </motion.div>}
      </div>
    </div>
  );
}
