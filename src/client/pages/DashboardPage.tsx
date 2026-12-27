import { Link } from 'react-router-dom';
import { Badge, EmptyState, ErrorState, Loading, PageHeader, useRemote } from '../components';
import { formatDate } from '../api';
import { useAuth } from '../App';

export default function DashboardPage() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useRemote<any>('/dashboard');
  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} retry={() => void reload()} />;
  const metrics = [
    ['资源总量', data.metrics.resources, '本校资源库'], ['正式可用资源', data.metrics.authorizedResources, '授权且审核通过'],
    ['适配资源包', data.metrics.adaptations, '含全部历史状态'], ['待教师审核', data.metrics.pendingReview, '需要人工处理'],
    ['失败任务', data.metrics.failedTasks, '保留记录，可重试'],
  ];
  return <>
    <PageHeader eyebrow="TEACHING WORKBENCH" title={`${user?.name}，欢迎回来`} description="从授权资源出发，完成课时场景配置、智能体适配、质量校验和教师终审。" actions={<Link className="button button-primary" to="/adaptations/new">新建教学适配</Link>} />
    <section className="metric-grid">{metrics.map(([label, value, note]) => <div className="metric" key={label}><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><span className="metric-note">{note}</span></div>)}</section>
    <div className="quick-grid">
      <section className="card"><div className="card-header"><h2>继续处理资源包</h2><Link to="/tasks">查看任务</Link></div>
        {data.recent.length ? <div className="list">{data.recent.map((item: any) => <Link className="list-row" to={`/adaptations/${item.id}`} key={item.id}><div><strong>{item.title}</strong><small>{item.lessonTitle} · 更新于 {formatDate(item.updatedAt)}</small></div><Badge value={item.status} /></Link>)}</div>
          : <EmptyState title="还没有适配资源包" description="从班级课时与授权资源开始，创建第一份场景化课时资源包。" action={<Link className="button button-primary" to="/adaptations/new">开始创建</Link>} />}
      </section>
      <section className="card"><div className="card-header"><h2>教学工作流</h2><span className="eyebrow">3 步核心路径</span></div><div className="quick-list">
        <Link to="/resources" className="quick-item"><span className="quick-index">01</span><div><strong>确认资源权利与教学审核</strong><small>上传、单元化、检索与来源追溯</small></div></Link>
        <Link to="/adaptations/new" className="quick-item"><span className="quick-index">02</span><div><strong>配置班级与八维场景</strong><small>选择课时和授权资源，运行四类智能体</small></div></Link>
        <Link to="/tasks" className="quick-item"><span className="quick-index">03</span><div><strong>校验、终审并导出</strong><small>DOCX 课时设计、PPTX 课件与 PDF 打印版</small></div></Link>
      </div></section>
    </div>
    <section className="card card-flat"><div className="card-header"><div><h2>当前提供方</h2><p>未配置外部模型时，平台明确使用本地模板，不伪造模型调用。</p></div><Link to="/admin">查看运行状态</Link></div><div className="status-line"><Badge value="authorized" /><span>授权资源检索 + 校本模板 + 规则校验</span></div></section>
  </>;
}
