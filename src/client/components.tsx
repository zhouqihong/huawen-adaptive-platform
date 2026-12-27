import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api } from './api';

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: string; actions?: ReactNode }) {
  return <header className="page-header"><div>{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h1>{title}</h1>{description && <p>{description}</p>}</div>{actions && <div className="page-actions">{actions}</div>}</header>;
}

const labels: Record<string, string> = {
  draft: '草稿', queued: '排队中', running: '运行中', validating: '校验中', review: '待教师审核', approved: '审核通过',
  rejected: '已退回', exported: '已导出', cancelled: '已取消', failed: '失败', completed: '已完成',
  authorized: '已授权', pending: '待确认', restricted: '限制使用',
};
export function Badge({ value }: { value: string }) {
  const tone = ['approved', 'exported', 'completed', 'authorized'].includes(value) ? 'success'
    : ['failed', 'rejected', 'restricted'].includes(value) ? 'danger'
      : ['review', 'running', 'queued', 'pending'].includes(value) ? 'warning' : 'neutral';
  return <span className={`badge badge-${tone}`}><span className="badge-dot" />{labels[value] || value}</span>;
}

export function Loading({ label = '正在读取工作区数据' }: { label?: string }) {
  return <div className="state-panel" role="status"><span className="spinner" />{label}</div>;
}
export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="state-panel state-error" role="alert"><strong>页面暂时无法加载</strong><p>{message}</p>{retry && <button className="button button-secondary" onClick={retry}>重新加载</button>}</div>;
}
export function EmptyState({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return <div className="state-panel"><span className="empty-mark">—</span><strong>{title}</strong><p>{description}</p>{action}</div>;
}
export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'success' | 'danger' }) {
  return <div className={`notice notice-${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>{children}</div>;
}

export function useRemote<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await api<T>(path)); } catch (reason) { setError(reason instanceof Error ? reason.message : '读取失败'); }
    finally { setLoading(false); }
  }, [path]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}

export function Progress({ value, label }: { value: number; label?: string }) {
  return <div className="progress-wrap"><progress max="100" value={value} aria-label={label || `完成 ${value}%`} /><span>{value}%</span></div>;
}
