import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Badge, EmptyState, ErrorState, Loading, Notice, PageHeader, Progress, useRemote } from '../components';

export default function TasksPage() {
  const { data, error, loading, reload } = useRemote<any>('/tasks');
  const [actionError, setActionError] = useState('');
  const [pendingTask, setPendingTask] = useState('');
  const act = async (taskId: string, action: 'retry' | 'cancel') => {
    setActionError(''); setPendingTask(taskId);
    try { await api(`/tasks/${taskId}/${action}`, { method: 'POST', body: '{}' }); await reload(); }
    catch (reason) { setActionError(reason instanceof Error ? reason.message : '任务操作失败，请稍后重试。'); }
    finally { setPendingTask(''); }
  };
  if (loading) return <Loading label="正在检查任务进度与超时状态" />;
  if (error) return <ErrorState message={error} retry={() => void reload()} />;
  return <>
    <PageHeader eyebrow="LONG-RUNNING TASKS" title="任务中心" description="集中查看四个智能体的执行进度、失败原因、取消状态与重试入口。失败和退回记录不会因评价而删除。" actions={<button className="button button-secondary" onClick={() => void reload()}>刷新任务状态</button>} />
    <Notice>长任务采用 Init → Step → Poll；每个步骤独立保存中间稿、日志和用量，心跳超时后可从已完成步骤重试。</Notice>
    {actionError && <Notice tone="danger">{actionError}</Notice>}
    {data.items.length ? <section className="card"><div className="table-scroll"><table><thead><tr><th>资源包</th><th>状态</th><th>当前步骤</th><th>进度</th><th>错误信息</th><th>操作</th></tr></thead><tbody>{data.items.map((task: any) => <tr key={task.id}><td><Link to={`/adaptations/${task.adaptationId}`}><strong>{task.adaptationTitle}</strong></Link><small>{task.id}</small></td><td><Badge value={task.status} /></td><td>{task.stepName}<small>{task.currentStep} / {task.totalSteps}</small></td><td><Progress value={task.progress} /></td><td>{task.error || '—'}</td><td><div className="page-actions"><Link className="button button-secondary button-small" to={`/adaptations/${task.adaptationId}`}>打开资源包</Link>{task.status === 'failed' && <button className="button button-primary button-small" disabled={pendingTask === task.id} onClick={() => void act(task.id, 'retry')}>{pendingTask === task.id ? '处理中…' : '重试'}</button>}{['queued', 'running'].includes(task.status) && <button className="button button-danger button-small" disabled={pendingTask === task.id} onClick={() => void act(task.id, 'cancel')}>{pendingTask === task.id ? '处理中…' : '取消'}</button>}</div></td></tr>)}</tbody></table></div></section> : <EmptyState title="暂无适配任务" description="新建教学适配后，可在这里查看分步执行与异常恢复状态。" action={<Link className="button button-primary" to="/adaptations/new">新建适配</Link>} />}
  </>;
}
