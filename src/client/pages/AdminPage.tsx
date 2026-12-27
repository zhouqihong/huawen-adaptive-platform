import { useState } from 'react';
import { api, downloadFile, formatDate } from '../api';
import { useAuth } from '../App';
import { Badge, ErrorState, Loading, Notice, PageHeader, useRemote } from '../components';

export default function AdminPage() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useRemote<any>('/admin');
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');
  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} retry={() => void reload()} />;
  const createUser = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setMessage(''); setFailure('');
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await api('/admin/users', { method: 'POST', body: JSON.stringify({ email: form.get('email'), name: form.get('name'), password: form.get('password'), role: form.get('role') }) });
      setMessage('新成员已加入当前学校工作区。'); await reload(); formElement.reset();
    } catch (reason) { setFailure(reason instanceof Error ? reason.message : '创建失败'); }
  };
  const exportData = async (systemBackup = false) => {
    setFailure(''); setMessage('');
    try {
      await downloadFile(systemBackup ? '/admin/backup' : '/admin/school-export', systemBackup ? 'huawen-backup.db' : 'school-export.json', { method: 'POST', body: '{}' });
      setMessage(systemBackup ? '整库备份已生成并下载。' : '本校逻辑数据已导出，不包含其他学校或账户密码。');
    } catch (reason) { setFailure(reason instanceof Error ? reason.message : '数据导出失败'); }
  };
  return <>
    <PageHeader eyebrow="WORKSPACE GOVERNANCE" title="系统管理" description="管理学校成员、查看审计与模型用量。学校角色仅可导出本校数据，整库备份由独立系统运维账户执行。" />
    {message && <Notice tone="success">{message}</Notice>}{failure && <Notice tone="danger">{failure}</Notice>}
    <section className="metric-grid"><div className="metric"><span className="metric-label">当前工作区</span><strong>{user?.schoolName}</strong><span className="metric-note">所有业务数据按 school_id 隔离</span></div><div className="metric"><span className="metric-label">模型提供方</span><strong>{data.model.name}</strong><span className="metric-note">{data.model.configured ? '外部模型仅生成草稿' : '未配置外部模型，不伪造调用'}</span></div><div className="metric"><span className="metric-label">审计记录</span><strong className="metric-value">{data.audits.length}</strong><span className="metric-note">显示最近 100 条</span></div><div className="metric"><span className="metric-label">用量记录</span><strong className="metric-value">{data.usage.length}</strong><span className="metric-note">显示最近 50 条</span></div>{user?.role === 'project_admin' && <div className="metric"><span className="metric-label">本校数据导出</span><button className="button button-primary button-small" onClick={() => void exportData()}>导出本校数据</button><span className="metric-note">JSON 格式，不含他校数据和密码</span></div>}{data.capabilities.systemBackup && <div className="metric"><span className="metric-label">系统整库备份</span><button className="button button-secondary button-small" onClick={() => void exportData(true)}>生成整库备份</button><span className="metric-note">仅独立系统运维账户</span></div>}</section>
    <div className="grid grid-2"><section className="card"><div className="card-header"><h2>工作区成员</h2><span>{data.users.length} 人</span></div><div className="table-scroll"><table><thead><tr><th>姓名</th><th>邮箱</th><th>角色</th></tr></thead><tbody>{data.users.map((member: any) => <tr key={member.id}><td>{member.name}</td><td>{member.email}</td><td>{member.role}</td></tr>)}</tbody></table></div></section>
      <section className="card"><div className="card-header"><div><h2>添加工作区成员</h2><p>新成员仅加入当前学校，不获得其他学校权限。</p></div></div><form className="form-grid" onSubmit={createUser}><div className="field"><label htmlFor="member-name">姓名</label><input id="member-name" name="name" required minLength={2} /></div><div className="field"><label htmlFor="member-email">工作邮箱</label><input id="member-email" name="email" type="email" required /></div><div className="field"><label htmlFor="member-password">初始密码</label><input id="member-password" name="password" type="password" minLength={10} maxLength={128} required /><small>至少 10 位；请通过安全渠道另行告知成员。</small></div><div className="field"><label htmlFor="member-role">角色</label><select id="member-role" name="role"><option value="teacher">教师</option><option value="resource_admin">资源管理员</option><option value="school_admin">学校管理员</option></select></div><div className="field-full"><button className="button button-primary">创建成员</button></div></form></section></div>
    <section className="card"><div className="card-header"><div><h2>操作审计</h2><p>记录资源审核、人工修改、终审、导出、任务与备份等关键动作。</p></div></div><div className="table-scroll"><table><thead><tr><th>时间</th><th>操作人</th><th>动作</th><th>对象</th><th>详情</th></tr></thead><tbody>{data.audits.map((item: any, index: number) => <tr key={`${item.createdAt}-${index}`}><td>{formatDate(item.createdAt)}</td><td>{item.userName}</td><td><Badge value={item.action} /></td><td>{item.entityType}<small>{item.entityId}</small></td><td><code>{JSON.stringify(item.detail)}</code></td></tr>)}</tbody></table></div></section>
    <section className="card"><div className="card-header"><div><h2>模型与本地引擎用量</h2><p>本地模板也记录步骤、状态与实测耗时，便于完整审计。</p></div></div><div className="table-scroll"><table><thead><tr><th>时间</th><th>提供方</th><th>模型或引擎</th><th>Tokens</th><th>耗时</th><th>状态</th></tr></thead><tbody>{data.usage.map((item: any, index: number) => <tr key={index}><td>{formatDate(item.createdAt)}</td><td>{item.provider}</td><td>{item.modelName}</td><td>{item.promptTokens} + {item.completionTokens}</td><td>{item.latencyMs} ms</td><td><Badge value={item.status} /></td></tr>)}</tbody></table></div></section>
  </>;
}
