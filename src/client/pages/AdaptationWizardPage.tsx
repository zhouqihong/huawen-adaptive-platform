import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { sceneFields, type SceneConfig } from '../../shared/types';
import { EmptyState, ErrorState, Loading, Notice, PageHeader, useRemote } from '../components';

export default function AdaptationWizardPage() {
  const navigate = useNavigate();
  const classes = useRemote<any>('/classes');
  const lessons = useRemote<any>('/lessons');
  const resources = useRemote<any>('/resources');
  const [step, setStep] = useState(1);
  const [classId, setClassId] = useState('');
  const [lessonId, setLessonId] = useState('');
  const [title, setTitle] = useState('');
  const [selected, setSelected] = useState<string[]>(['resource-lesson', 'resource-culture', 'resource-assessment']);
  const [query, setQuery] = useState('');
  const [scene, setScene] = useState<SceneConfig>({ countryLanguage: '', schoolNorms: '', learnerProfile: '', textbookLesson: '', teachingObjectives: '', knowledgeRules: '题号唯一，题答对应，引用可追溯，总分为100分。', teacherRequirements: '包含课件、分层练习、语言文化适配与课堂评价。', rightsSafety: '仅使用授权资源，不采集学生敏感信息，教师终审后使用。' });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const availableLessons = useMemo(() => lessons.data?.items.filter((lesson: any) => lesson.classId === classId) || [], [lessons.data, classId]);
  const currentClass = classes.data?.items.find((item: any) => item.id === classId);
  const currentLesson = lessons.data?.items.find((item: any) => item.id === lessonId);
  useEffect(() => {
    if (!classId && classes.data?.items.length) setClassId(classes.data.items[0].id);
  }, [classes.data, classId]);
  useEffect(() => {
    if (availableLessons.length && !availableLessons.some((lesson: any) => lesson.id === lessonId)) setLessonId(availableLessons[0].id);
  }, [availableLessons, lessonId]);
  useEffect(() => {
    if (!currentClass || !currentLesson) return;
    if (!title) setTitle(`${currentLesson.title}｜场景化资源包`);
    setScene((previous) => ({ ...previous,
      countryLanguage: previous.countryLanguage || `${currentClass.country}；家庭语言：${currentClass.homeLanguages.join('、')}；课堂以中文实践为主。`,
      schoolNorms: previous.schoolNorms || `${currentLesson.durationMinutes}分钟课时；使用校本课时模板与评价规范。`,
      learnerProfile: previous.learnerProfile || currentClass.learnerProfile,
      textbookLesson: previous.textbookLesson || `${currentLesson.textbook}｜${currentLesson.unitName}｜${currentLesson.title}`,
      teachingObjectives: previous.teachingObjectives || currentLesson.objectives,
    }));
  }, [currentClass, currentLesson, title]);
  if (classes.loading || lessons.loading || resources.loading) return <Loading />;
  const loadError = classes.error || lessons.error || resources.error;
  if (loadError) return <ErrorState message={loadError} />;
  const authorized = resources.data.items.filter((item: any) => item.rightsStatus === 'authorized' && item.reviewStatus === 'approved');
  const filtered = authorized.filter((item: any) => `${item.title}${item.sourceName}${item.goals.join('')}`.toLowerCase().includes(query.toLowerCase()));
  const create = async () => {
    setSubmitting(true); setError('');
    try {
      const response = await api<any>('/adaptations', { method: 'POST', body: JSON.stringify({ classId, lessonId, title, scene, resourceIds: selected }) });
      navigate(`/adaptations/${response.adaptationId}`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : '创建失败'); setSubmitting(false); }
  };
  return <>
    <PageHeader eyebrow="ADAPTATION WIZARD" title="新建教学适配" description="依次确认班级课时、授权资源和八维教学场景。创建后由四类智能体分步生成可编辑草稿。" />
    {error && <Notice tone="danger">{error}</Notice>}
    <div className="stepper">{[['1', '班级与课时'], ['2', '授权资源'], ['3', '八维场景']].map(([number, label], index) => <div className={`step ${step === index + 1 ? 'active' : step > index + 1 ? 'done' : ''}`} key={number}><small>步骤 {number}</small>{label}</div>)}</div>
    {step === 1 && <section className="card"><div className="card-header"><div><h2>确认教学对象与课时</h2><p>班级学情将自动进入八维场景配置，可在下一步继续修改。</p></div></div>{classes.data.items.length ? <div className="form-grid"><div className="field"><label htmlFor="adaptation-class">班级</label><select id="adaptation-class" value={classId} onChange={(event) => setClassId(event.target.value)}>{classes.data.items.map((item: any) => <option value={item.id} key={item.id}>{item.name}｜{item.country}</option>)}</select><small>{currentClass?.learnerProfile}</small></div><div className="field"><label htmlFor="adaptation-lesson">课时</label><select id="adaptation-lesson" value={lessonId} onChange={(event) => setLessonId(event.target.value)}>{availableLessons.map((item: any) => <option value={item.id} key={item.id}>{item.title}｜{item.durationMinutes} 分钟</option>)}</select><small>{currentLesson?.objectives}</small></div><div className="field field-full"><label htmlFor="adaptation-title">资源包名称</label><input id="adaptation-title" value={title} onChange={(event) => setTitle(event.target.value)} minLength={2} maxLength={200} required /></div></div> : <EmptyState title="请先建立班级与课时" description="适配任务必须关联真实教学对象和课时目标。" action={<button className="button button-primary" onClick={() => navigate('/classes')}>前往班级与课时</button>} />}{classes.data.items.length > 0 && !availableLessons.length && <Notice tone="danger">当前班级暂无课时，请先在“班级与课时”页面新建课时，再返回继续。</Notice>}<div className="form-actions"><button className="button button-primary" disabled={!classId || !lessonId || title.trim().length < 2} onClick={() => setStep(2)}>下一步：选择授权资源</button></div></section>}
    {step === 2 && <section className="card"><div className="card-header"><div><h2>选择正式可用资源</h2><p>仅显示已授权且教学审核通过的资源，最多选择 10 项。</p></div><span>已选 {selected.length} / 10</span></div><div className="filter-bar"><input aria-label="筛选正式资源" placeholder="按名称、来源或目标筛选" value={query} onChange={(event) => setQuery(event.target.value)} /></div><div className="resource-select">{filtered.map((item: any) => <label className={`resource-option ${selected.includes(item.id) ? 'selected' : ''}`} key={item.id}><input type="checkbox" checked={selected.includes(item.id)} onChange={() => setSelected((previous) => previous.includes(item.id) ? previous.filter((value) => value !== item.id) : [...previous, item.id].slice(0, 10))} /><div><strong>{item.title}</strong><small>{item.sourceName} · {item.sourceVersion} · {item.goals.join('、')}</small></div></label>)}</div><div className="form-actions"><button className="button button-secondary" onClick={() => setStep(1)}>上一步</button><button className="button button-primary" disabled={!selected.length} onClick={() => setStep(3)}>下一步：配置八维场景</button></div></section>}
    {step === 3 && <section className="card"><div className="card-header"><div><h2>八维场景确认</h2><p>以下内容将约束草稿生成和质量校验。请教师核对，不要把权利或终审责任交给模型。</p></div></div><div className="scene-grid">{sceneFields.map((field) => <div className="scene-field field" key={field.key}><label htmlFor={`scene-${field.key}`}>{field.label}</label><small>{field.hint}</small><textarea id={`scene-${field.key}`} value={scene[field.key]} onChange={(event) => setScene({ ...scene, [field.key]: event.target.value })} minLength={2} maxLength={2000} required /></div>)}</div><div className="form-actions"><button className="button button-secondary" onClick={() => setStep(2)}>上一步</button><button className="button button-primary" disabled={submitting || Object.values(scene).some((value) => value.trim().length < 2)} onClick={() => void create()}>{submitting ? '正在创建任务…' : '创建适配任务并进入运行页'}</button></div></section>}
  </>;
}
