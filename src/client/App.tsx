import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { NavLink, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, setCsrfToken } from './api';
import type { SessionPayload } from '../shared/types';
import { Loading } from './components';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import ResourcesPage from './pages/ResourcesPage';
import ResourceDetailPage from './pages/ResourceDetailPage';
import AdaptationWizardPage from './pages/AdaptationWizardPage';
import AdaptationDetailPage from './pages/AdaptationDetailPage';
import ClassesPage from './pages/ClassesPage';
import ResearchPage from './pages/ResearchPage';
import AnalyticsPage from './pages/AnalyticsPage';
import TasksPage from './pages/TasksPage';
import AdminPage from './pages/AdminPage';

const AuthContext = createContext<{
  user: SessionPayload['user'] | null; login: (payload: SessionPayload) => void; logout: () => Promise<void>;
}>({ user: null, login: () => undefined, logout: async () => undefined });
export const useAuth = () => useContext(AuthContext);

function ProtectedLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  const navigation = [
    ['/', '工作台', '总览'], ['/resources', '资源中心', '授权'], ['/adaptations/new', '新建适配', '场景'],
    ['/classes', '班级课时', '学情'], ['/tasks', '任务中心', '进度'], ['/research', '需求调研', '反馈'],
    ['/analytics', '评价分析', '证据'], ['/admin', '系统管理', '审计'],
  ];
  return <div className="app-shell">
    <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
      <NavLink to="/" className="brand" onClick={() => setMenuOpen(false)}><span className="brand-mark">华</span><span><strong>华文智配</strong><small>教学资源智能适配平台</small></span></NavLink>
      <div className="workspace-card"><span>当前工作区</span><strong>{user.schoolName}</strong><small>数据按学校工作区隔离</small></div>
      <nav className="main-nav" aria-label="主导航">{navigation.map(([to, label, meta]) => <NavLink key={to} to={to} end={to === '/'} onClick={() => setMenuOpen(false)}><span>{label}</span><small>{meta}</small></NavLink>)}</nav>
      <div className="sidebar-note"><strong>教师主导 · 权利先行</strong><p>智能体只生成草稿，教师终审后方可导出正式资源。</p></div>
    </aside>
    {menuOpen && <button className="sidebar-scrim" aria-label="关闭导航" onClick={() => setMenuOpen(false)} />}
    <div className="main-column">
      <header className="topbar"><button className="menu-button" aria-label="打开导航" onClick={() => setMenuOpen(!menuOpen)}>菜单</button><div className="topbar-path">海外华校教学支持 <span>/</span> 场景化适配</div><div className="user-menu"><span className="role-label">{({ teacher: '教师', school_admin: '学校管理员', resource_admin: '资源管理员', project_admin: '项目管理员' } as any)[user.role]}</span><strong>{user.name}</strong><button className="text-button" onClick={() => void logout()}>退出</button></div></header>
      <main className="main-content"><Outlet /></main>
      <footer className="app-footer">华文智配 · 本地教学应用 <span>授权资源检索｜八维场景适配｜教师终审发布</span></footer>
    </div>
  </div>;
}

export default function App() {
  const [user, setUser] = useState<SessionPayload['user'] | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  useEffect(() => {
    api<SessionPayload>('/auth/me').then((payload) => { setCsrfToken(payload.csrfToken); setUser(payload.user); })
      .catch(() => setUser(null)).finally(() => setLoading(false));
    const unauthorized = () => setUser(null);
    window.addEventListener('auth:unauthorized', unauthorized);
    return () => window.removeEventListener('auth:unauthorized', unauthorized);
  }, []);
  const login = (payload: SessionPayload) => { setCsrfToken(payload.csrfToken); setUser(payload.user); };
  const logout = async () => { try { await api('/auth/logout', { method: 'POST' }); } finally { setCsrfToken(''); setUser(null); navigate('/login'); } };
  if (loading) return <div className="boot-screen"><span className="brand-mark">华</span><Loading label="正在进入华文智配工作区" /></div>;
  return <AuthContext.Provider value={{ user, login, logout }}><Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route element={<ProtectedLayout />}>
      <Route path="/" element={<DashboardPage />} />
      <Route path="/resources" element={<ResourcesPage />} />
      <Route path="/resources/:id" element={<ResourceDetailPage />} />
      <Route path="/adaptations/new" element={<AdaptationWizardPage />} />
      <Route path="/adaptations/:id" element={<AdaptationDetailPage />} />
      <Route path="/classes" element={<ClassesPage />} />
      <Route path="/tasks" element={<TasksPage />} />
      <Route path="/research" element={<ResearchPage />} />
      <Route path="/analytics" element={<AnalyticsPage />} />
      <Route path="/admin" element={<AdminPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Route>
  </Routes></AuthContext.Provider>;
}
