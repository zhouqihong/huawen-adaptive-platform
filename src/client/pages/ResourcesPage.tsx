import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Badge, EmptyState, ErrorState, Loading, Notice, PageHeader, useRemote } from '../components';

export default function ResourcesPage() {
  const { data, error, loading, reload } = useRemote<any>('/resources');
  const [query, setQuery] = useState('分层练习');
  const [results, setResults] = useState<any[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');
  const [uploading, setUploading] = useState(false);
  const search = async (event?: React.FormEvent) => {
    event?.preventDefault(); setSearching(true); setFailure('');
    try { const response = await api<any>(`/resources/search?q=${encodeURIComponent(query)}`); setResults(response.items); }
    catch (reason) { setFailure(reason instanceof Error ? reason.message : '检索失败'); }
    finally { setSearching(false); }
  };
  const upload = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setUploading(true); setMessage(''); setFailure('');
    try {
      const response = await api<any>('/resources', { method: 'POST', body: new FormData(event.currentTarget) });
      setMessage(`资源“${response.item.title}”已上传并切分为 ${response.unitCount} 个资源单元。当前状态：${response.item.rightsStatus === 'authorized' ? '已授权' : '待权利确认'}。`);
      setShowUpload(false); await reload();
    } catch (reason) { setFailure(reason instanceof Error ? reason.message : '上传失败'); }
    finally { setUploading(false); }
  };
  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} retry={() => void reload()} />;
  return <>
    <PageHeader eyebrow="AUTHORIZED RESOURCE LIBRARY" title="授权资源中心" description="统一管理来源、版本、权利状态、教学审核和资源单元；未通过双重准入的资源不会进入正式检索。" actions={<button className="button button-primary" onClick={() => setShowUpload(!showUpload)}>{showUpload ? '收起上传表单' : '上传教学资源'}</button>} />
    {message && <Notice tone="success">{message}</Notice>}{failure && <Notice tone="danger">{failure}</Notice>}
    {showUpload && <section className="card"><div className="card-header"><div><h2>上传并单元化资源</h2><p>支持 TXT、MD、DOCX、PDF、PPTX，单文件不超过 10MB。教师上传后默认待权利确认与教学审核。</p></div></div>
      <form className="form-grid" onSubmit={upload}>
        <div className="field field-full"><label htmlFor="resource-file">资源文件</label><input id="resource-file" name="file" type="file" accept=".txt,.md,.docx,.pdf,.pptx" required /></div>
        <div className="field"><label htmlFor="resource-title">资源名称</label><input id="resource-title" name="title" minLength={2} maxLength={200} required placeholder="例如：第一单元课时设计" /></div>
        <div className="field"><label htmlFor="resource-type">资源类型</label><select id="resource-type" name="resourceType"><option value="lesson">课时设计</option><option value="slides">课件</option><option value="assessment">练习与评价</option><option value="culture">文化材料</option><option value="document">其他文档</option></select></div>
        <div className="field"><label htmlFor="resource-source">来源机构或作者</label><input id="resource-source" name="sourceName" required placeholder="须填写真实来源" /></div>
        <div className="field"><label htmlFor="resource-version">来源版本</label><input id="resource-version" name="sourceVersion" required defaultValue="1.0" /></div>
        <div className="field"><label htmlFor="resource-rights">权利状态</label><select id="resource-rights" name="rightsStatus" defaultValue="pending"><option value="pending">待确认</option><option value="authorized">已获授权</option><option value="restricted">限制使用</option></select></div>
        <div className="field"><label htmlFor="resource-review">教学审核</label><select id="resource-review" name="reviewStatus" defaultValue="draft"><option value="draft">草稿待审</option><option value="approved">审核通过</option><option value="rejected">审核退回</option></select></div>
        <div className="field"><label htmlFor="resource-language">适用语言</label><input id="resource-language" name="language" defaultValue="中文" /></div><div className="field"><label htmlFor="resource-country">适用国别</label><input id="resource-country" name="country" defaultValue="通用" /></div>
        <div className="field"><label htmlFor="resource-level">适用水平</label><input id="resource-level" name="level" defaultValue="初中" /></div><div className="field"><label htmlFor="resource-goals">教学目标标签</label><input id="resource-goals" name="goals" placeholder="以逗号分隔" /></div>
        <div className="field field-full"><label htmlFor="resource-rights-note">权利与使用范围说明</label><textarea id="resource-rights-note" name="rightsNote" required minLength={2} placeholder="说明授权依据、允许使用的范围及限制；不得上传权利不明的学生个人信息。" /></div>
        <div className="field-full form-actions"><button className="button button-primary" disabled={uploading}>{uploading ? '正在解析与保存…' : '上传并生成资源单元'}</button><small>原始文件保留，系统建议稿不会覆盖原稿。</small></div>
      </form></section>}
    <section className="card"><form className="filter-bar" onSubmit={search}><div><h2>混合检索</h2><small>关键词 + 特征向量 + RRF 融合重排，结果附来源单元</small></div><div className="inline-form"><input aria-label="检索授权资源" value={query} onChange={(event) => setQuery(event.target.value)} required /><button className="button button-secondary" disabled={searching}>{searching ? '检索中…' : '检索正式资源'}</button></div></form>
      {results && (results.length ? <div>{results.map((item) => <div className="source-card" key={item.unitId}><strong>{item.title}｜{item.heading}</strong><p>{item.snippet}</p><small>{item.sourceName} · 版本 {item.sourceVersion} · 单元 {item.unitId} · RRF {item.rrfScore.toFixed(4)}</small></div>)}</div> : <EmptyState title="没有匹配的正式资源" description="请调整关键词，或先完成资源授权与教学审核。" />)}
    </section>
    <section className="card"><div className="card-header"><h2>资源清单</h2><span>{data.items.length} 项</span></div>{data.items.length ? <div className="table-scroll"><table><thead><tr><th>资源</th><th>类型 / 水平</th><th>来源版本</th><th>权利状态</th><th>教学审核</th><th>操作</th></tr></thead><tbody>{data.items.map((item: any) => <tr key={item.id}><td><Link to={`/resources/${item.id}`}><strong>{item.title}</strong></Link><small>{item.originalName}</small></td><td>{item.resourceType}<small>{item.level} · {item.language}</small></td><td>{item.sourceName}<small>{item.sourceVersion}</small></td><td><Badge value={item.rightsStatus} /></td><td><Badge value={item.reviewStatus} /></td><td><Link className="button button-secondary button-small" to={`/resources/${item.id}`}>查看与审核</Link></td></tr>)}</tbody></table></div> : <EmptyState title="资源库为空" description="上传第一项获授权的教学资源，建立可追溯的校本资源库。" />}</section>
  </>;
}
