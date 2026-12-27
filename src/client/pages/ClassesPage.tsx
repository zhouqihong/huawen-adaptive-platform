import { useState } from 'react';
import { api } from '../api';
import { ErrorState, Loading, Notice, PageHeader, useRemote } from '../components';

export default function ClassesPage() {
  const classes = useRemote<any>('/classes');
  const lessons = useRemote<any>('/lessons');
  const [formType, setFormType] = useState<'class' | 'lesson'>('class');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(''); setMessage('');
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      if (formType === 'class') {
        await api('/classes', { method: 'POST', body: JSON.stringify({ name: form.get('name'), country: form.get('country'), homeLanguages: String(form.get('homeLanguages')).split(/[,，]/).map((item) => item.trim()).filter(Boolean), learnerProfile: form.get('learnerProfile') }) });
        setMessage('班级已建立，可在教学适配中使用。'); await classes.reload();
      } else {
        await api('/lessons', { method: 'POST', body: JSON.stringify({ classId: form.get('classId'), title: form.get('title'), textbook: form.get('textbook'), unitName: form.get('unitName'), durationMinutes: Number(form.get('durationMinutes')), objectives: form.get('objectives') }) });
        setMessage('课时已建立并关联班级。'); await lessons.reload();
      }
      formElement.reset();
    } catch (reason) { setError(reason instanceof Error ? reason.message : '保存失败'); }
  };
  if (classes.loading || lessons.loading) return <Loading />;
  if (classes.error || lessons.error) return <ErrorState message={classes.error || lessons.error} />;
  return <>
    <PageHeader eyebrow="CLASSES & LESSONS" title="班级与课时" description="维护国别语言、班级学情、教材课时与教学目标，为八维场景适配提供可信输入。" />
    {message && <Notice tone="success">{message}</Notice>}{error && <Notice tone="danger">{error}</Notice>}
    <div className="quick-grid"><section className="card"><div className="tabs"><button className={formType === 'class' ? 'active' : ''} onClick={() => setFormType('class')}>新建班级</button><button className={formType === 'lesson' ? 'active' : ''} onClick={() => setFormType('lesson')}>新建课时</button></div>
      <form className="form-grid" key={formType} onSubmit={submit}>{formType === 'class' ? <><div className="field"><label htmlFor="class-name">班级名称</label><input id="class-name" name="name" required minLength={2} placeholder="例如：七年级混合班" /></div><div className="field"><label htmlFor="class-country">所在国别或地区</label><input id="class-country" name="country" required minLength={2} /></div><div className="field field-full"><label htmlFor="class-languages">学生家庭语言</label><input id="class-languages" name="homeLanguages" required placeholder="以逗号分隔，例如：意大利语、普通话" /></div><div className="field field-full"><label htmlFor="class-profile">班级学情</label><textarea id="class-profile" name="learnerProfile" required placeholder="年龄段、中文水平差异、学习特点与分层需求；不要填写可识别学生身份的信息。" /></div></> : <><div className="field"><label htmlFor="lesson-class">关联班级</label><select id="lesson-class" name="classId">{classes.data.items.map((item: any) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></div><div className="field"><label htmlFor="lesson-title">课时名称</label><input id="lesson-title" name="title" required minLength={2} /></div><div className="field"><label htmlFor="lesson-textbook">教材与版本</label><input id="lesson-textbook" name="textbook" required /></div><div className="field"><label htmlFor="lesson-unit">单元</label><input id="lesson-unit" name="unitName" required /></div><div className="field"><label htmlFor="lesson-duration">课时长度（分钟）</label><input id="lesson-duration" name="durationMinutes" type="number" min="10" max="240" defaultValue="45" required /></div><div className="field field-full"><label htmlFor="lesson-objectives">教学目标</label><textarea id="lesson-objectives" name="objectives" required /></div></>}<div className="field-full"><button className="button button-primary">保存{formType === 'class' ? '班级' : '课时'}</button></div></form></section>
      <section className="card"><div className="card-header"><h2>配置原则</h2></div><div className="quick-list"><div className="quick-item"><span className="quick-index">01</span><div><strong>学情描述去标识化</strong><small>只记录教学所需群体特征，不记录姓名、联系方式等信息。</small></div></div><div className="quick-item"><span className="quick-index">02</span><div><strong>目标可观察、可评价</strong><small>明确学生课后能够理解和完成的任务。</small></div></div><div className="quick-item"><span className="quick-index">03</span><div><strong>课时与资源共同约束</strong><small>适配时还需选择获授权的教材、练习或文化资源。</small></div></div></div></section></div>
    <section className="card"><div className="card-header"><h2>班级清单</h2><span>{classes.data.items.length} 个班级</span></div><div className="table-scroll"><table><thead><tr><th>班级</th><th>国别</th><th>家庭语言</th><th>学情</th><th>课时数</th></tr></thead><tbody>{classes.data.items.map((item: any) => <tr key={item.id}><td><strong>{item.name}</strong></td><td>{item.country}</td><td>{item.homeLanguages.join('、')}</td><td>{item.learnerProfile}</td><td>{lessons.data.items.filter((lesson: any) => lesson.classId === item.id).length}</td></tr>)}</tbody></table></div></section>
    <section className="card"><div className="card-header"><h2>课时清单</h2><span>{lessons.data.items.length} 个课时</span></div><div className="table-scroll"><table><thead><tr><th>课时</th><th>所属班级</th><th>教材单元</th><th>时长</th><th>教学目标</th></tr></thead><tbody>{lessons.data.items.map((item: any) => <tr key={item.id}><td><strong>{item.title}</strong></td><td>{classes.data.items.find((classItem: any) => classItem.id === item.classId)?.name}</td><td>{item.textbook}<small>{item.unitName}</small></td><td>{item.durationMinutes} 分钟</td><td>{item.objectives}</td></tr>)}</tbody></table></div></section>
  </>;
}
