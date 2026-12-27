import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';
import { Badge, ErrorState, Loading, Notice, PageHeader, useRemote } from '../components';

export default function ResourceDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data, error, loading, reload } = useRemote<any>(`/resources/${id}`);
  const library = useRemote<any>('/resources');
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');
  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} retry={() => void reload()} />;
  const item = data.item;
  const canReview = ['resource_admin', 'school_admin', 'project_admin'].includes(user!.role);
  const review = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setFailure(''); setMessage('');
    const form = new FormData(event.currentTarget);
    try {
      await api(`/resources/${id}/review`, { method: 'POST', body: JSON.stringify({ rightsStatus: form.get('rightsStatus'), rightsNote: form.get('rightsNote'), reviewStatus: form.get('reviewStatus') }) });
      setMessage('权利与教学审核状态已更新，审计日志已记录。'); await reload();
    } catch (reason) { setFailure(reason instanceof Error ? reason.message : '审核失败'); }
  };
  const linkResource = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    try {
      await api(`/resources/${id}/dependencies`, { method: 'POST', body: JSON.stringify({ targetId: form.get('targetId'), relation: form.get('relation') }) });
      setMessage('知识关联已建立。'); await reload();
    } catch (reason) { setFailure(reason instanceof Error ? reason.message : '关联失败'); }
  };
  return <>
    <PageHeader eyebrow="RESOURCE PROVENANCE" title={item.title} description={`${item.sourceName} · ${item.sourceVersion} · ${item.originalName}`} actions={<Link className="button button-secondary" to="/resources">返回资源中心</Link>} />
    {message && <Notice tone="success">{message}</Notice>}{failure && <Notice tone="danger">{failure}</Notice>}
    <div className="metric-grid"><div className="metric"><span className="metric-label">权利状态</span><Badge value={item.rightsStatus} /><span className="metric-note">正式检索必要条件</span></div><div className="metric"><span className="metric-label">教学审核</span><Badge value={item.reviewStatus} /><span className="metric-note">正式检索必要条件</span></div><div className="metric"><span className="metric-label">资源单元</span><strong className="metric-value">{data.units.length}</strong><span className="metric-note">检索与引用最小单元</span></div><div className="metric"><span className="metric-label">适用范围</span><strong>{item.country} · {item.level}</strong><span className="metric-note">{item.language}</span></div><div className="metric"><span className="metric-label">知识关联</span><strong className="metric-value">{data.dependencies.length}</strong><span className="metric-note">同工作区内关联</span></div></div>
    <div className="grid grid-2"><section className="card"><div className="card-header"><h2>来源与权利说明</h2></div><p>{item.rightsNote}</p><div className="source-card"><strong>来源追溯</strong><p>{item.sourceName}｜版本 {item.sourceVersion}</p><small>资源 ID：{item.id}<br />原始文件：{item.originalName}</small></div><div><strong>教学目标标签</strong><p>{item.goals.length ? item.goals.join('、') : '未设置'}</p></div></section>
      <section className="card"><div className="card-header"><h2>权利与教学审核</h2>{!canReview && <Badge value="pending" />}</div>{canReview ? <form className="form-grid" key={`${item.rightsStatus}-${item.reviewStatus}-${item.updatedAt}`} onSubmit={review}><div className="field"><label htmlFor="review-rights">权利状态</label><select id="review-rights" name="rightsStatus" defaultValue={item.rightsStatus}><option value="authorized">已授权</option><option value="pending">待确认</option><option value="restricted">限制使用</option></select></div><div className="field"><label htmlFor="review-status">教学审核</label><select id="review-status" name="reviewStatus" defaultValue={item.reviewStatus}><option value="draft">草稿待审</option><option value="approved">审核通过</option><option value="rejected">审核退回</option></select></div><div className="field field-full"><label htmlFor="review-note">审核与权利说明</label><textarea id="review-note" name="rightsNote" defaultValue={item.rightsNote} required /></div><div className="field-full"><button className="button button-primary">保存审核结论</button></div></form> : <Notice>当前角色可查看来源与单元，但无权变更权利或教学审核状态。请联系资源管理员或学校管理员。</Notice>}</section></div>
    <section className="card"><div className="card-header"><div><h2>资源单元与引用范围</h2><p>每个单元均可作为检索结果和资源包引用锚点。</p></div><span>{data.units.length} 个单元</span></div>{data.units.map((unit: any) => <details className="source-card" key={unit.id}><summary><strong>{unit.ordinal}. {unit.heading}</strong></summary><p>{unit.content}</p><small>{unit.id} · 关键词：{unit.keywords.slice(0, 12).join('、')}</small></details>)}</section>
    <section className="card"><div className="card-header"><h2>知识关联</h2><span>同一学校工作区内建立</span></div>{data.dependencies.map((dependency: any) => <div className="list-row" key={dependency.id}><div><strong>{dependency.relation}</strong><Link to={`/resources/${dependency.targetId}`}>{dependency.title}</Link></div></div>)}
      {canReview && <form className="inline-form" onSubmit={linkResource}><div className="field"><label htmlFor="dependency-target">目标资源</label><select id="dependency-target" name="targetId" required>{library.data?.items.filter((resource: any) => resource.id !== id).map((resource: any) => <option value={resource.id} key={resource.id}>{resource.title}</option>)}</select></div><div className="field"><label htmlFor="dependency-relation">关系类型</label><input id="dependency-relation" name="relation" defaultValue="支撑课时设计" required /></div><button className="button button-secondary">建立关联</button></form>}</section>
  </>;
}
