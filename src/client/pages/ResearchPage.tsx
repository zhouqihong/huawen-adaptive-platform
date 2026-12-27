import { useState } from 'react';
import { api } from '../api';
import { ErrorState, Loading, Notice, PageHeader, useRemote } from '../components';

export default function ResearchPage() {
  const surveys = useRemote<any>('/surveys');
  const adaptations = useRemote<any>('/adaptations');
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  if (surveys.loading || adaptations.loading) return <Loading />;
  if (surveys.error || adaptations.error) return <ErrorState message={surveys.error || adaptations.error} />;
  const approved = adaptations.data.items.filter((item: any) => ['approved', 'exported'].includes(item.status));
  const submitSurvey = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(''); setMessage('');
    const form = new FormData(event.currentTarget);
    try { await api(`/surveys/${form.get('surveyId')}/responses`, { method: 'POST', body: JSON.stringify({ answers, comment: form.get('comment') }) }); setMessage('问卷已提交。评价分析将按实际样本重新计算。'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '提交失败'); }
  };
  const submitFeedback = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(''); setMessage('');
    const form = new FormData(event.currentTarget);
    try { await api('/feedback', { method: 'POST', body: JSON.stringify({ adaptationId: form.get('adaptationId'), adopted: form.get('adopted') === 'true', prepMinutesBefore: Number(form.get('prepMinutesBefore')), prepMinutesAfter: Number(form.get('prepMinutesAfter')), editMinutes: Number(form.get('editMinutes')), rating: Number(form.get('rating')), comment: form.get('comment') }) }); setMessage('采用反馈已保存，将纳入备课用时与修改负担分析。'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '提交失败'); }
  };
  return <>
    <PageHeader eyebrow="RESEARCH & FEEDBACK" title="需求调研与采用反馈" description="记录教师 AI 素养、实际采用、备课用时与修改负担。所有指标只来自实际提交，不预置虚假试点结论。" />
    {message && <Notice tone="success">{message}</Notice>}{error && <Notice tone="danger">{error}</Notice>}
    {surveys.data.items.map((survey: any) => <section className="card" key={survey.id}><div className="card-header"><div><h2>{survey.title}</h2><p>请按实际情况选择：1 很不同意，2 不同意，3 一般，4 同意，5 很同意。</p></div><span>{survey.surveyType}</span></div><form onSubmit={submitSurvey}><input type="hidden" name="surveyId" value={survey.id} />{survey.questions.map((question: any, index: number) => <div className="exercise-editor" key={question.id}><strong>{index + 1}. {question.text}</strong><div className="form-actions">{[1, 2, 3, 4, 5].map((value) => <label className="checkbox-row" key={value}><input type="radio" name={question.id} value={value} checked={answers[question.id] === value} onChange={() => setAnswers({ ...answers, [question.id]: value })} required /><span>{value}</span></label>)}</div></div>)}<div className="field"><label htmlFor={`survey-comment-${survey.id}`}>开放性意见</label><textarea id={`survey-comment-${survey.id}`} name="comment" placeholder="记录具体困难、适配需求或改进建议。" /></div><div className="form-actions"><button className="button button-primary">提交调研问卷</button></div></form></section>)}
    <section className="card"><div className="card-header"><div><h2>资源包采用与备课用时反馈</h2><p>仅可评价已审核或已导出的资源包。用时以分钟计，按教师实际记录填写。</p></div></div>{approved.length ? <form className="form-grid" onSubmit={submitFeedback}><div className="field field-full"><label htmlFor="feedback-adaptation">资源包</label><select id="feedback-adaptation" name="adaptationId">{approved.map((item: any) => <option value={item.id} key={item.id}>{item.title}｜{item.status}</option>)}</select></div><div className="field"><label htmlFor="feedback-adopted">是否实际采用</label><select id="feedback-adopted" name="adopted"><option value="true">已用于课堂</option><option value="false">未采用</option></select></div><div className="field"><label htmlFor="feedback-rating">教师评分（1—5）</label><input id="feedback-rating" type="number" name="rating" min="1" max="5" defaultValue="4" required /></div><div className="field"><label htmlFor="feedback-before">以往同类备课用时</label><input id="feedback-before" type="number" name="prepMinutesBefore" min="0" max="10000" required /></div><div className="field"><label htmlFor="feedback-after">使用平台后备课用时</label><input id="feedback-after" type="number" name="prepMinutesAfter" min="0" max="10000" required /></div><div className="field"><label htmlFor="feedback-edit">修改草稿所用时间</label><input id="feedback-edit" type="number" name="editMinutes" min="0" max="10000" required /></div><div className="field field-full"><label htmlFor="feedback-comment">采用情况与问题说明</label><textarea id="feedback-comment" name="comment" /></div><div className="field-full"><button className="button button-primary">保存采用反馈</button></div></form> : <Notice>暂无可评价的正式资源包。完成教师终审后，即可回到本页记录实际采用情况。</Notice>}</section>
  </>;
}
