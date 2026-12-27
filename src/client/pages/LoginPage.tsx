import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import type { SessionPayload } from '../../shared/types';
import { useAuth } from '../App';
import { Notice } from '../components';

const accounts = [
  ['教师', 'teacher@huawen.local'], ['资源管理员', 'resource@huawen.local'],
  ['学校管理员', 'admin@huawen.local'], ['项目管理员', 'project@huawen.local'],
];

export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [demoMode, setDemoMode] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => {
    api<{ demoMode: boolean }>('/auth/config').then((config) => {
      setDemoMode(config.demoMode);
      if (config.demoMode) { setEmail('teacher@huawen.local'); setPassword('Huawen2026!'); }
    }).catch(() => setDemoMode(false));
  }, []);
  if (user) return <Navigate to="/" replace />;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setSubmitting(true); setError('');
    try {
      const payload = await api<SessionPayload>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      login(payload); navigate((location.state as any)?.from || '/', { replace: true });
    } catch (reason) { setError(reason instanceof Error ? reason.message : '登录失败'); }
    finally { setSubmitting(false); }
  };
  return <div className="login-page">
    <section className="login-story">
      <div className="brand"><span className="brand-mark">华</span><span><strong>华文智配</strong><small>教学资源智能适配平台</small></span></div>
      <div className="login-copy"><span className="eyebrow">RESOURCE ADAPTATION WORKSPACE</span><h1>让既有教学资源，真正进入华校课堂。</h1><p>面向海外华校教师与资源管理员，将授权教材、课件和练习转化为可追溯、可修改、可审核、可导出的课时资源包。</p></div>
      <div className="login-principles"><div><strong>权利先行</strong><small>授权与教学审核双重准入</small></div><div><strong>场景适配</strong><small>八维场景约束四类任务智能体</small></div><div><strong>教师终审</strong><small>正式版本始终由教师决定</small></div></div>
    </section>
    <section className="login-panel"><form className="login-form" onSubmit={submit}>
      <span className="eyebrow">学校工作区登录</span><h2>继续今天的备课工作</h2><p>账户、资源与适配任务均在所属学校工作区内隔离。</p>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="field"><label htmlFor="email">工作邮箱</label><input id="email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required /></div>
      <div className="field"><label htmlFor="password">密码</label><input id="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></div>
      <button className="button button-primary" disabled={submitting}>{submitting ? '正在验证账户…' : '进入学校工作区'}</button>
      {demoMode && <div className="demo-accounts"><p>演示账户统一密码：Huawen2026!。仅用于功能验证，请勿录入真实师生信息、未授权教材或敏感数据。</p><div className="demo-buttons">{accounts.map(([label, account]) => <button type="button" className="button button-secondary button-small" key={account} onClick={() => { setEmail(account); setPassword('Huawen2026!'); }}>{label}</button>)}</div></div>}
    </form></section>
  </div>;
}
