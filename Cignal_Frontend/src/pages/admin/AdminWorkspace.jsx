import { useState, useRef, useEffect, useMemo, lazy } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  CreditCard,
  ReceiptText,
  Headset,
  Wrench,
  Bell,
  AlignJustify,
  X,
  Satellite,
  LogOut,
  ShieldCheck,
  Clock,
  AlertTriangle,
  AlertCircle,
  Info,
  Tv,
  ChartNoAxesCombined,
  WalletCards,
  Siren,
  Store,
} from 'lucide-react';
import { getAllLoadRequests } from '../../api/loadRequestApi';
import notificationApi from '../../api/notificationApi';
import authApi from '../../api/authApi';

const AdminDashboard = lazy(() => import('./AdminDashboard'));
const AdminCustomers = lazy(() => import('./AdminCustomers'));
const AdminCustomerProfile = lazy(() => import('./AdminCustomerProfile'));
const AdminTickets = lazy(() => import('./AdminTickets'));
const AdminTechnicianRequests = lazy(() => import('./AdminTechnicianRequests'));
const AdminPOS = lazy(() => import('./AdminPOS'));
const AdminPlans = lazy(() => import('./AdminPlans'));
const AdminTransactions = lazy(() => import('./AdminTransactions'));
const AdminLoadRequests = lazy(() => import('./AdminLoadRequests'));
const AdminAnalytics = lazy(() => import('./AdminAnalytics'));
const AdminIncidents = lazy(() => import('./AdminIncidents'));
const AdminSecurity = lazy(() => import('./AdminSecurity'));

const navGroups = [
  {
    group: 'Overview',
    items: [
      {
        icon: LayoutDashboard,
        label: 'Dashboard',
        path: '/admin-dashboard',
        key: 'dashboard',
      },
    ],
  },
  {
    group: 'Subscriber Management',
    items: [
      {
        icon: Users,
        label: 'Subscribers',
        path: '/admin/customers',
        key: 'customers',
      },
      {
        icon: Headset,
        label: 'Tickets',
        path: '/admin/tickets',
        key: 'tickets',
      },
      {
        icon: Wrench,
        label: 'Technician Requests',
        path: '/admin/technicians',
        key: 'technicians',
      },
      {
        icon: Siren,
        label: 'Incidents / Outages',
        path: '/admin/incidents',
        key: 'incidents',
      },
    ],
  },
  {
    group: 'Prepaid & Billing',
    items: [
      {
        icon: Tv,
        label: 'Plans',
        path: '/admin/plans',
        key: 'plans',
      },
      {
        icon: Store,
        label: 'Prepaid Load Management',
        path: '/admin/pos',
        key: 'pos',
      },
      {
        icon: ReceiptText,
        label: 'Transactions',
        path: '/admin/transactions',
        key: 'transactions',
      },
      {
        icon: WalletCards,
        label: 'Load Requests',
        path: '/admin/load-requests',
        key: 'load-requests',
      },
    ],
  },
  {
    group: 'Analytics',
    items: [
      {
        icon: ChartNoAxesCombined,
        label: 'Analytics',
        path: '/admin/analytics',
        key: 'analytics',
      },
    ],
  },
  {
    group: 'Security',
    items: [
      {
        icon: ShieldCheck,
        label: 'Admin Security',
        path: '/admin/security',
        key: 'security',
      },
    ],
  },
];

function getSectionFromPath(pathname) {
  if (/^\/admin\/customers\/\d+$/.test(pathname)) {
    return 'customer-profile';
  }

  for (const group of navGroups) {
    const found = group.items.find((item) => item.path === pathname);
    if (found) return found.key;
  }

  return 'dashboard';
}

function useLiveClock() {
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  return now;
}

function useOutsideClick(ref, callback) {
  useEffect(() => {
    function handleClick(event) {
      if (ref.current && !ref.current.contains(event.target)) {
        callback();
      }
    }

    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [ref, callback]);
}

const notifIcon = {
  critical: {
    icon: AlertTriangle,
    color: 'text-red-500 bg-red-50',
  },
  warning: {
    icon: AlertCircle,
    color: 'text-orange-500 bg-orange-50',
  },
  info: {
    icon: Info,
    color: 'text-blue-500 bg-blue-50',
  },
  admin_ticket: {
    icon: Headset,
    color: 'text-red-500 bg-red-50',
  },
  admin_technician: {
    icon: Wrench,
    color: 'text-orange-500 bg-orange-50',
  },
  admin_load_request: {
    icon: WalletCards,
    color: 'text-blue-500 bg-blue-50',
  },
  admin_payment: {
    icon: CreditCard,
    color: 'text-green-500 bg-green-50',
  },
  admin_customer: {
    icon: Users,
    color: 'text-purple-500 bg-purple-50',
  },
  admin_message: {
    icon: Info,
    color: 'text-blue-500 bg-blue-50',
  },
  admin_incident: {
    icon: Siren,
    color: 'text-amber-600 bg-amber-50',
  },
};

function notificationTitle(type = '') {
  const titles = {
    admin_ticket: 'New Support Ticket',
    admin_technician: 'Technician Request',
    admin_load_request: 'Load Request',
    admin_payment: 'Payment Update',
    admin_customer: 'Subscriber Update',
    admin_message: 'Ticket Reply',
    admin_incident: 'Possible Common Issue',
    load_request: 'Load Request',
    payment: 'Payment Update',
    ticket: 'Ticket Update',
    technician: 'Technician Update',
    welcome: 'Welcome',
  };

  return titles[type] || 'Notification';
}


function notificationTarget(type = '') {
  const targets = {
    admin_ticket: '/admin/tickets',
    admin_message: '/admin/tickets',
    admin_technician: '/admin/technicians',
    admin_load_request: '/admin/load-requests',
    admin_payment: '/admin/load-requests',
    admin_customer: '/admin/customers',
    admin_incident: '/admin/incidents',
  };

  return targets[type] || null;
}

function timeAgo(dateValue) {
  if (!dateValue) return 'Just now';

  const diff = Date.now() - new Date(dateValue).getTime();
  const seconds = Math.max(1, Math.floor(diff / 1000));
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (seconds < 60) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (hours < 24) return `${hours} hr ago`;
  if (days < 7) return `${days} day${days > 1 ? 's' : ''} ago`;

  return new Date(dateValue).toLocaleDateString('en-PH');
}

function normalizeNotification(row) {
  return {
    id: row.id,
    type: row.type || 'info',
    title: notificationTitle(row.type),
    desc: row.message || 'New notification',
    time: timeAgo(row.created_at),
    read: Boolean(row.is_read),
  };
}

export default function AdminWorkspace() {
  const location = useLocation();
  const navigate = useNavigate();
  const now = useLiveClock();

  const activeSection = useMemo(
    () => getSectionFromPath(location.pathname),
    [location.pathname]
  );

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [adminIdentity, setAdminIdentity] = useState({ username: '', photo: '' });
  useEffect(() => {
    let mounted = true;
    let objectUrl = null;
    let revision = 0;
    const loadIdentity = async () => {
      const current = ++revision;
      try {
        const response = await authApi.adminSecurityInfo();
        if (!mounted || current !== revision) return;
        const username = String(response.data?.security?.username || '').trim();
        let nextUrl = null;
        try {
          const photoResponse = await authApi.adminGetProfilePhoto();
          if (mounted && current === revision) nextUrl = URL.createObjectURL(photoResponse.data);
        } catch (_error) { /* New accounts may not have photos. */ }
        if (!mounted || current !== revision) { if (nextUrl) URL.revokeObjectURL(nextUrl); return; }
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        objectUrl = nextUrl;
        setAdminIdentity({ username, photo: nextUrl || '' });
      } catch (_error) {
        // Never show a different user's image or demo name on failed identity lookup.
        if (mounted && current === revision) setAdminIdentity({ username: '', photo: '' });
      }
    };
    loadIdentity();
    window.addEventListener('cignalcare:admin-photo-changed', loadIdentity);
    return () => {
      mounted = false;
      window.removeEventListener('cignalcare:admin-photo-changed', loadIdentity);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, []);
  const [notifOpen, setNotifOpen] = useState(false);
  const [newLoadCount, setNewLoadCount] = useState(0);
  const [notifList, setNotifList] = useState([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifError, setNotifError] = useState('');
  const [notifRetryKey, setNotifRetryKey] = useState(0);

  const notifRef = useRef(null);

  useOutsideClick(notifRef, () => setNotifOpen(false));

  useEffect(() => {
    const token = localStorage.getItem('token');
    const user = JSON.parse(localStorage.getItem('adminUser') || '{}');

    if (!token || user.role !== 'admin') {
      navigate('/admin-login', { replace: true });
    }
  }, [navigate]);

  useEffect(() => {
    // Fetch one record at most; server supplies the filtered TOTAL across all pages.
    // Never use the length of the current page as a notification count.
    let active = true;
    getAllLoadRequests({
      params: { view: 'filtered', page: 1, pageSize: 1, status: 'Received' },
    })
      .then((response) => {
        if (!active) return;
        const total = response.data?.pagination?.total;
        if (Number.isSafeInteger(total) && total >= 0) setNewLoadCount(total);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [location.pathname]);

  useEffect(() => {
    let active = true;
    let busy = false;

    async function loadNotifications() {
      if (!active || busy || document.visibilityState === 'hidden') return;
      busy = true;
      setNotifLoading(true);
      try {
        const response = await notificationApi.getMine();
        if (!active) return;
        setNotifList((response.data?.notifications || []).map(normalizeNotification));
        setNotifError('');
      } catch (error) {
        console.error('LOAD ADMIN NOTIFICATIONS ERROR:', error);
        if (active) setNotifError('Unable to refresh notifications.');
      } finally {
        busy = false;
        if (active) setNotifLoading(false);
      }
    }

    const onVisible = () => {
      if (document.visibilityState === 'visible') loadNotifications();
    };
    loadNotifications();
    const timer = setInterval(loadNotifications, 30000);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [notifRetryKey]);


  const handleNotificationClick = async (notification) => {
    if (!notification) return;

    if (!notification.read) {
      setNotifList((prev) =>
        prev.map((item) =>
          item.id === notification.id ? { ...item, read: true } : item
        )
      );

      try {
        await notificationApi.markRead(notification.id);
      } catch (error) {
        console.error('MARK NOTIFICATION READ ERROR:', error);
        setNotifList((prev) => prev.map((item) => item.id === notification.id ? { ...item, read: false } : item));
        setNotifError('Unable to mark notification as read.');
      }
    }

    setNotifOpen(false);
    const target = notificationTarget(notification.type);
    if (target) navigate(target);
  };

  const handleMarkAllRead = async () => {
    try {
      await notificationApi.markAllRead();
      setNotifList((prev) => prev.map((notification) => ({ ...notification, read: true })));
      setNotifError('');
    } catch (error) {
      console.error('MARK NOTIFICATIONS READ ERROR:', error);
      setNotifError('Unable to mark all notifications as read.');
    }
  };

  const adminName = adminIdentity.username || 'Administrator';

  const adminInitials = adminName
    .split(' ')
    .map((name) => name[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const unread = notifList.filter((notification) => !notification.read).length;

  const dateStr = now.toLocaleDateString('en-PH', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const timeStr = now.toLocaleTimeString('en-PH', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const logout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('adminUser');
    navigate('/admin-login');
  };

  const renderContent = () => {
    switch (activeSection) {
      case 'dashboard':
        return <AdminDashboard />;
      case 'customers':
        return <AdminCustomers />;
      case 'customer-profile':
        return <AdminCustomerProfile />;
      case 'tickets':
        return <AdminTickets />;
      case 'technicians':
        return <AdminTechnicianRequests />;
      case 'incidents':
        return <AdminIncidents />;
      case 'plans':
        return <AdminPlans />;
      case 'pos':
        return <AdminPOS />;
      case 'transactions':
        return <AdminTransactions />;
      case 'load-requests':
        return <AdminLoadRequests />;
      case 'analytics':
        return <AdminAnalytics />;
      case 'security':
        return <AdminSecurity />;
      default:
        return <AdminDashboard />;
    }
  };

  return (
    <div className="admin-shell flex h-[100dvh] w-full overflow-hidden bg-[#f6f7f9]">
      {/* SIDEBAR */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[88vw] max-w-60 flex-col bg-[#101827] transition-transform duration-300 sm:w-60 lg:relative lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center gap-2 bg-[#cc0000] px-3 py-3">
          <img src="/images/CignalLogo4.png" alt="CignalCare+" className="h-12 w-12 shrink-0 rounded-lg object-contain" />
          <div className="flex min-w-0 flex-col leading-tight">
            <span className="text-sm font-bold tracking-wide text-white">
              CignalCare+
            </span>
            <span className="text-xs leading-tight text-red-200">
              Descallar Satellite Services
            </span>
          </div>

          <button
            className="ml-auto text-white lg:hidden"
            onClick={() => setSidebarOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-4">
          <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-red-500/60 bg-[#cc0000] text-sm font-semibold text-white">
            {adminIdentity.photo ? <img src={adminIdentity.photo} alt="Signed-in administrator profile" className="h-full w-full object-cover" /> : adminInitials}
          </div>

          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white" title={adminName}>{adminName}</p>
            <div className="mt-0.5 flex items-center gap-1">
              <ShieldCheck size={10} className="text-[#cc0000]" />
              <p className="text-xs text-gray-400">Administrator</p>
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-3">
          {navGroups.map((group) => (
            <div key={group.group}>
              <p
                className="mb-1.5 px-3 uppercase text-gray-500"
                style={{
                  fontSize: '9px',
                  fontWeight: 700,
                  letterSpacing: '0.1em',
                }}
              >
                {group.group}
              </p>

              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const badge =
                    item.key === 'load-requests' && newLoadCount > 0
                      ? newLoadCount
                      : 0;

                  const isActive =
                    activeSection === item.key ||
                    (item.key === 'customers' &&
                      activeSection === 'customer-profile');

                  return (
                    <button
                      key={item.key}
                      onClick={() => {
                        navigate(item.path);
                        setSidebarOpen(false);
                      }}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] font-medium transition-colors ${
                        isActive
                          ? 'bg-[#cc0000] text-white shadow-sm'
                          : 'text-slate-300 hover:bg-white/[0.07] hover:text-white'
                      }`}
                    >
                      <div className="relative flex-shrink-0">
                        <item.icon size={17} />

                        {badge > 0 && (
                          <span className="absolute -right-1.5 -top-1.5 flex h-3.5 w-3.5 animate-pulse items-center justify-center rounded-full bg-yellow-400 text-[8px] font-bold text-gray-900">
                            {badge}
                          </span>
                        )}
                      </div>

                      <span className="flex-1 text-left">{item.label}</span>

                      {badge > 0 && (
                        <span className="rounded-full bg-yellow-400 px-1.5 py-0.5 text-[9px] font-bold text-gray-900">
                          {badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="space-y-2 border-t border-white/10 px-4 py-3">
          <button
            onClick={logout}
            className="flex w-full items-center gap-2 rounded-lg bg-red-900/30 px-3 py-2 text-xs font-medium text-red-400 transition-colors hover:bg-red-900/50 hover:text-red-300"
          >
            <LogOut size={13} />
            Logout
          </button>

          <p className="text-xs text-gray-600">© 2026 · Balayan, Batangas</p>
        </div>
      </aside>

      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* MAIN */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex min-h-14 flex-shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3">
          <button
            className="p-1 text-gray-500 hover:text-gray-700 lg:hidden"
            onClick={() => setSidebarOpen(true)}
          >
            <AlignJustify size={20} />
          </button>

          <div className="flex items-center gap-1.5 rounded-md border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs text-gray-600">
            <Clock size={12} className="text-gray-400" />
            <span className="font-medium tabular-nums">{timeStr}</span>
            <span className="ml-1.5 hidden text-gray-400 md:inline">{dateStr}</span>
          </div>

          <div className="flex-1" />

          {/* Notifications */}
          <div ref={notifRef} className="relative">
            <button
              onClick={() => setNotifOpen(!notifOpen)}
              className="relative rounded-lg p-2 transition-colors hover:bg-gray-100"
            >
              <Bell size={18} className={unread > 0 && !notifOpen ? "text-gray-600 admin-notification-attention" : "text-gray-600"} />

              {unread > 0 && (
                <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#cc0000] text-[9px] font-bold text-white">
                  {unread}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="fixed left-4 right-4 top-16 z-50 overflow-hidden rounded-xl border border-gray-100 bg-white shadow-xl sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80">
                <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
                  <p className="text-sm font-semibold text-gray-800">
                    Notifications
                  </p>

                  <button
                    onClick={handleMarkAllRead}
                    className="text-xs text-[#cc0000] hover:underline"
                  >
                    Mark all read
                  </button>
                </div>

                {notifError && (
                  <div role="alert" className="flex items-center justify-between gap-2 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    <span>{notifError}</span>
                    <button type="button" onClick={() => setNotifRetryKey((value) => value + 1)} className="font-semibold underline">Retry</button>
                  </div>
                )}
                <div className="max-h-72 divide-y divide-gray-50 overflow-y-auto">
                  {notifLoading && notifList.length === 0 ? (
                    <div className="px-4 py-8 text-center text-xs text-gray-400">
                      Loading notifications...
                    </div>
                  ) : notifList.length === 0 ? (
                    <div className="px-4 py-8 text-center text-xs text-gray-400">
                      {notifError ? 'Notifications are unavailable.' : 'No notifications yet.'}
                    </div>
                  ) : (
                    notifList.map((notification) => {
                      const config = notifIcon[notification.type] || notifIcon.info;
                      const Icon = config.icon;

                      return (
                        <div
                          key={notification.id}
                          onClick={() => handleNotificationClick(notification)}
                          className={`flex cursor-pointer items-start gap-3 px-4 py-3 hover:bg-gray-50 ${
                            !notification.read ? 'bg-blue-50/30' : ''
                          }`}
                        >
                          <div
                            className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full ${config.color}`}
                          >
                            <Icon size={13} />
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-gray-800">
                              {notification.title}
                            </p>
                            <p className="mt-0.5 text-xs leading-relaxed text-gray-500">
                              {notification.desc}
                            </p>
                            <p
                              className="mt-1 text-gray-400"
                              style={{ fontSize: '10px' }}
                            >
                              {notification.time}
                            </p>
                          </div>

                          {!notification.read && (
                            <div className="mt-1 h-2 w-2 flex-shrink-0 rounded-full bg-[#cc0000]" />
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

        </header>

        <main className="min-w-0 flex-1 overflow-y-auto p-3 sm:p-4 lg:p-6 xl:p-7">
          {renderContent()}
        </main>
      </div>
    </div>
  );
}