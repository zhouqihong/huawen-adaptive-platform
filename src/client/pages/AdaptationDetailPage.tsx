import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, downloadFile } from '../api';
import type { AdaptationContent } from '../../shared/types';
import { Badge, ErrorState, Loading, Notice, PageHeader, Progress, useRemote } from '../components';

const stepNames = ['备课课件', '分层练习', '语言文化适配', '质量校验'];

export default function AdaptationDetailPage() {
  const { id } = useParams();
  const detail = useRemote<any>(`/adaptations/${id}`);
  const versions = useRemote<any>(`/adaptations/${id}/versions`);
  const [content, setContent] = useState<AdaptationContent | null>(null);
  const [tab, setTab] = useState('design');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');
  const [reason, setReason] = useState('');
  const autoRun = useRef(false);
  useEffect(() => { if (detail.data?.item.content) setContent(detail.data.item.content); }, [detail.data?.item.updatedAt]);
  if (detail.error) return <ErrorState message={detail.error} retry={() => void detail.reload()} />;
  if (detail.loading || !content) return <Loading label="正在读取资源包与任务状态" />;
  const item = detail.data.item;
  const task = detail.data.task;
  const blockers = content.quality.issues.filter((issue) => issue.severity === 'blocker');
  const refresh = async () => { await Promise.all([detail.reload(), versions.reload()]); };
  const step = async () => {
    setBusy('step'); setFailure('');
    try { await api(`/tasks/${task.id}/step`, { method: 'POST', body: JSON.stringify({ expectedStep: task.currentStep }) }); await refresh(); }
    catch (reasonValue) { setFailure(reasonValue instanceof Error ? reasonValue.message : '执行失败'); }
    finally { setBusy(''); }
  };
  const runAll = async () => {
    autoRun.current = true; setBusy('auto'); setFailure('');
    try {
      let current = task;
      while (autoRun.current && current && current.currentStep < 4 && !['failed', 'cancelled', 'completed'].includes(current.status)) {
        const response = await api<any>(`/tasks/${current.id}/step`, { method: 'POST', body: JSON.stringify({ expectedStep: current.currentStep }) });
        current = response.item;
        detail.setData((previous: any) => ({ ...previous, task: current }));
      }
      await refresh(); setMessage('任务步骤已执行，所有中间稿与版本均已保存。');
    } catch (reasonValue) { setFailure(reasonValue instanceof Error ? reasonValue.message : '执行失败'); }
    finally { autoRun.current = false; setBusy(''); }
  };
  const cancel = async () => {
    autoRun.current = false; setBusy('cancel');
    try { await api(`/tasks/${task.id}/cancel`, { method: 'POST', body: '{}' }); await refresh(); }
    catch (reasonValue) { setFailure(reasonValue instanceof Error ? reasonValue.message : '取消失败'); }
    finally { setBusy(''); }
  };
  const retry = async () => {
    setBusy('retry');
    try { await api(`/tasks/${task.id}/retry`, { method: 'POST', body: '{}' }); await refresh(); }
    catch (reasonValue) { setFailure(reasonValue instanceof Error ? reasonValue.message : '重试失败'); }
    finally { setBusy(''); }
  };
  const save = async () => {
    setBusy('save'); setMessage(''); setFailure('');
    try {
      await api(`/adaptations/${id}/content`, { method: 'PUT', body: JSON.stringify(content) });
      setMessage('教师修改已保存，质量校验已重新执行。'); await refresh();
    } catch (reasonValue) { setFailure(reasonValue instanceof Error ? reasonValue.message : '保存失败'); }
    finally { setBusy(''); }
  };
  const review = async (decision: 'approved' | 'rejected') => {
    setBusy(decision); setFailure(''); setMessage('');
    try {
      await api(`/adaptations/${id}/review`, { method: 'POST', body: JSON.stringify({ decision, reason }) });
      setMessage(decision === 'approved' ? '教师终审通过，现已可以导出正式资源包。' : '资源包已退回，退回原因与版本均已保留。');
      await refresh();
    } catch (reasonValue) { setFailure(reasonValue instanceof Error ? reasonValue.message : '审核失败'); }
    finally { setBusy(''); }
  };
  const exportFile = async (format: string) => {
    setBusy(format); setFailure('');
    try { await downloadFile(`/adaptations/${id}/export/${format}`, `${item.title}.${format}`); await refresh(); }
    catch (reasonValue) { setFailure(reasonValue instanceof Error ? reasonValue.message : '导出失败'); }
    finally { setBusy(''); }
  };
  const editable = ['review', 'rejected'].includes(item.status);
  return <>
    <PageHeader eyebrow="LESSON RESOURCE PACKAGE" title={item.title} description={`资源包 ${item.id} · 创建于 ${new Date(item.createdAt).toLocaleString('zh-CN')}`} actions={<Link className="button button-secondary" to="/tasks">任务中心</Link>} />
    {message && <Notice tone="success">{message}</Notice>}{failure && <Notice tone="danger">{failure}</Notice>}
    <section className="card"><div className="detail-hero"><div><div className="status-line"><Badge value={item.status} /><span>提供方：{content.provider === 'local-template' ? '授权资源检索 + 校本模板 + 规则校验' : 'OpenAI 兼容模型（草稿）'}</span></div>{task && <><div className="task-strip">{stepNames.map((name, index) => <div className={`task-step ${task.currentStep > index ? 'done' : task.currentStep === index && !['completed', 'cancelled'].includes(task.status) ? 'active' : ''}`} key={name}><small>步骤 {index + 1}</small><strong>{name}</strong></div>)}</div><Progress value={task.progress} label="适配任务进度" />{task.error && <Notice tone="danger">{task.error}</Notice>}</>}</div><div className="page-actions">
      {task && ['queued', 'running'].includes(task.status) && <><button className="button button-secondary" disabled={Boolean(busy)} onClick={() => void step()}>执行下一步</button><button className="button button-primary" disabled={Boolean(busy)} onClick={() => void runAll()}>{busy === 'auto' ? '正在逐步执行…' : '运行全部步骤'}</button><button className="button button-danger" disabled={busy === 'cancel'} onClick={() => void cancel()}>取消任务</button></>}
      {task?.status === 'failed' && <button className="button button-primary" disabled={Boolean(busy)} onClick={() => void retry()}>从已完成步骤重试</button>}
      {editable && <button className="button button-primary" disabled={Boolean(busy)} onClick={() => void save()}>{busy === 'save' ? '正在保存…' : '保存教师修改并校验'}</button>}
    </div></div></section>
    <div className="tabs">{[['design', '课时与课件'], ['exercises', '分层练习与答案'], ['culture', '语言文化适配'], ['quality', '质量与版本']].map(([value, label]) => <button className={tab === value ? 'active' : ''} onClick={() => setTab(value)} key={value}>{label}</button>)}</div>
    {tab === 'design' && <section className="card"><div className="card-header"><div><h2>课时设计</h2><p>教师可直接修订目标、活动时长、课堂指令和课件要点。</p></div></div><div className="form-grid"><div className="field field-full"><label htmlFor="design-title">课时标题</label><input id="design-title" disabled={!editable} value={content.lessonDesign.title} onChange={(event) => setContent({ ...content, lessonDesign: { ...content.lessonDesign, title: event.target.value } })} /></div><div className="field field-full"><label htmlFor="design-overview">课时概述</label><textarea id="design-overview" disabled={!editable} value={content.lessonDesign.overview} onChange={(event) => setContent({ ...content, lessonDesign: { ...content.lessonDesign, overview: event.target.value } })} /></div><div className="field field-full"><label htmlFor="design-objectives">教学目标（每行一项）</label><textarea id="design-objectives" disabled={!editable} value={content.lessonDesign.objectives.join('\n')} onChange={(event) => setContent({ ...content, lessonDesign: { ...content.lessonDesign, objectives: event.target.value.split('\n') } })} /></div></div><h3>课堂活动</h3>{content.lessonDesign.activities.map((activity, index) => <div className="activity-row" key={`${activity.stage}-${index}`}><div className="field"><label htmlFor={`activity-stage-${index}`}>环节</label><input id={`activity-stage-${index}`} disabled={!editable} value={activity.stage} onChange={(event) => { const activities = [...content.lessonDesign.activities]; activities[index] = { ...activity, stage: event.target.value }; setContent({ ...content, lessonDesign: { ...content.lessonDesign, activities } }); }} /></div><div className="field"><label htmlFor={`activity-minutes-${index}`}>分钟</label><input id={`activity-minutes-${index}`} disabled={!editable} type="number" min="1" value={activity.minutes} onChange={(event) => { const activities = [...content.lessonDesign.activities]; activities[index] = { ...activity, minutes: Number(event.target.value) }; setContent({ ...content, lessonDesign: { ...content.lessonDesign, activities } }); }} /></div><div className="field"><label htmlFor={`activity-instruction-${index}`}>课堂指令</label><input id={`activity-instruction-${index}`} disabled={!editable} value={activity.instruction} onChange={(event) => { const activities = [...content.lessonDesign.activities]; activities[index] = { ...activity, instruction: event.target.value }; setContent({ ...content, lessonDesign: { ...content.lessonDesign, activities } }); }} /></div></div>)}
      <h3>可编辑课件页面</h3>{content.slides.map((slide, index) => <div className="exercise-editor" key={`${slide.title}-${index}`}><div className="field"><label htmlFor={`slide-title-${index}`}>第 {index + 1} 页标题</label><input id={`slide-title-${index}`} disabled={!editable} value={slide.title} onChange={(event) => { const slides = [...content.slides]; slides[index] = { ...slide, title: event.target.value }; setContent({ ...content, slides }); }} /></div><div className="field"><label htmlFor={`slide-bullets-${index}`}>页面要点（每行一项）</label><textarea id={`slide-bullets-${index}`} disabled={!editable} value={slide.bullets.join('\n')} onChange={(event) => { const slides = [...content.slides]; slides[index] = { ...slide, bullets: event.target.value.split('\n') }; setContent({ ...content, slides }); }} /></div><small>来源单元：{slide.sourceUnitIds.join('、') || '未关联'}</small></div>)}</section>}
    {tab === 'exercises' && <section className="card"><div className="card-header"><div><h2>题目、答案与评价规则</h2><p>题号、答案、分值和引用由同一校验器检查，跨载体保持一致。</p></div></div>{content.exercises.map((exercise, index) => <div className="exercise-editor" key={exercise.id}><div className="exercise-meta"><Badge value={exercise.level} /><strong>{exercise.id}</strong><div className="field"><label htmlFor={`exercise-score-${index}`}>分值</label><input id={`exercise-score-${index}`} disabled={!editable} type="number" min="1" max="100" value={exercise.score} onChange={(event) => { const exercises = [...content.exercises]; exercises[index] = { ...exercise, score: Number(event.target.value) }; setContent({ ...content, exercises }); }} /></div></div><div className="field"><label htmlFor={`exercise-question-${index}`}>题目</label><textarea id={`exercise-question-${index}`} disabled={!editable} value={exercise.question} onChange={(event) => { const exercises = [...content.exercises]; exercises[index] = { ...exercise, question: event.target.value }; setContent({ ...content, exercises }); }} /></div><div className="field"><label htmlFor={`exercise-answer-${index}`}>参考答案或评价规则</label><textarea id={`exercise-answer-${index}`} disabled={!editable} value={exercise.answer} onChange={(event) => { const exercises = [...content.exercises]; exercises[index] = { ...exercise, answer: event.target.value }; setContent({ ...content, exercises }); }} /></div><small>来源单元：{exercise.sourceUnitIds.join('、') || '未关联'}</small></div>)}</section>}
    {tab === 'culture' && <section className="card"><div className="card-header"><div><h2>语言文化适配说明</h2><p>避免文化本质化与隐私采集，保留教师的校本判断。</p></div></div>{content.culturalNotes.map((note, index) => <div className="field" key={index}><label htmlFor={`culture-note-${index}`}>适配说明 {index + 1}</label><textarea id={`culture-note-${index}`} disabled={!editable} value={note} onChange={(event) => { const culturalNotes = [...content.culturalNotes]; culturalNotes[index] = event.target.value; setContent({ ...content, culturalNotes }); }} /></div>)}</section>}
    {tab === 'quality' && <><section className="card"><div className="card-header"><h2>质量校验报告</h2><Badge value={blockers.length ? 'failed' : 'approved'} /></div><div className="quality-grid">{[['内容规则得分', content.quality.contentAccuracy], ['答案完整率', content.quality.answerAccuracy], ['跨载体规则一致率', content.quality.crossCarrierConsistency]].map(([label, value]) => <div className="quality-item" key={label as string}><span>{label}</span><strong>{value}%</strong><small>当前规则校验结果，不替代真实课堂评价</small></div>)}</div>{content.quality.issues.length ? content.quality.issues.map((issue, index) => <div className="issue" key={`${issue.code}-${index}`}><Badge value={issue.severity === 'blocker' ? 'failed' : 'pending'} /><div className="issue-content"><strong>{issue.code}</strong><p>{issue.message}</p></div></div>) : <Notice tone="success">未发现权利、隐私、题答或跨载体一致性阻断项。仍需教师进行专业终审。</Notice>}</section>
      <section className="card"><div className="card-header"><h2>版本时间线</h2><span>{versions.data?.items.length || 0} 个版本</span></div><div className="timeline">{versions.data?.items.map((version: any) => <div className="timeline-item" key={version.id}><strong>V{version.versionNo}｜{version.versionType}</strong><p>{version.note}</p><small>{version.createdBy} · {new Date(version.createdAt).toLocaleString('zh-CN')}</small></div>)}</div></section></>}
    <section className="card"><div className="card-header"><div><h2>授权资源引用</h2><p>所有引用均定位到具体资源单元，可用于教师复核。</p></div><span>{content.citations.length} 条</span></div>{content.citations.map((citation) => <Link to={`/resources/${citation.resourceId}`} className="source-card" key={citation.unitId}><strong>{citation.title}｜{citation.heading}</strong><p>{citation.snippet}</p><small>{citation.sourceName} · {citation.sourceVersion} · {citation.unitId}</small></Link>)}</section>
    <section className="card"><div className="card-header"><div><h2>教师终审与正式导出</h2><p>严重权利、隐私或越权问题不能被其他质量得分抵消。</p></div><Badge value={item.status} /></div>{item.reviewReason && <Notice tone="danger">退回原因：{item.reviewReason}</Notice>}{editable && <><div className="field"><label htmlFor="review-reason">退回修改原因（退回时必填）</label><textarea id="review-reason" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="具体说明需修改的内容、位置与理由。" /></div><div className="form-actions"><button className="button button-primary" disabled={Boolean(busy) || blockers.length > 0} onClick={() => void review('approved')}>确认专业审核并发布正式版本</button><button className="button button-danger" disabled={Boolean(busy) || !reason.trim()} onClick={() => void review('rejected')}>退回修改</button>{blockers.length > 0 && <small>请先处理 {blockers.length} 个阻断项。</small>}</div></>}{['approved', 'exported'].includes(item.status) && <div className="form-actions"><button className="button button-primary" disabled={Boolean(busy)} onClick={() => void exportFile('docx')}>导出 DOCX 课时设计与题答</button><button className="button button-primary" disabled={Boolean(busy)} onClick={() => void exportFile('pptx')}>导出 PPTX 可编辑课件</button><button className="button button-secondary" disabled={Boolean(busy)} onClick={() => void exportFile('pdf')}>导出 PDF 打印版</button></div>}</section>
  </>;
}
