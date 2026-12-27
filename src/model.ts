export const kinds = ['Task','Follow-up','Meeting','1:1','Note','Person','Project'] as const
export type Kind = typeof kinds[number]
export const areas = ['Delivery','People','Technical','Strategy','Stakeholders','Culture'] as const
export const states = ['On track','At risk','Blocked','Completed'] as const
export type Entry = {
  id:string, kind:Kind, title:string, details:string, day:string, time:string, minutes:number,
  area:typeof areas[number], person:string, project:string, members:string[],
  done:string, status:typeof states[number], role:string, photo:string
}
export type Data = { name:string, items:Entry[] }
export function dateKey(d=new Date()){
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
export const dateOf=(key:string)=>new Date(key+'T12:00:00')
export function shift(day:string,n:number){
  const d=dateOf(day)
  d.setDate(d.getDate()+n)
  return dateKey(d)
}
export const displayDate=(day:string,opts:Intl.DateTimeFormatOptions={month:'short',day:'numeric'})=>dateOf(day).toLocaleDateString('en-US',opts)
export const prettyDay=(d:string,today:string)=>d===today?'Today':d===shift(today,1)?'Tomorrow':d===shift(today,-1)?'Yesterday':displayDate(d)
export function timeLabel(time:string){
  const h=Number(time.slice(0,2))
  return (h%12||12)+time.slice(2)+(h>=12?' PM':' AM')
}
export const timed=(kind:Kind)=>kind==='Meeting'||kind==='1:1'
export const checkable=(kind:Kind)=>kind==='Task'||kind==='Follow-up'
export const compare=(a:Entry,b:Entry)=>(a.day+a.time).localeCompare(b.day+b.time)
export const agenda=(items:Entry[],day:string)=>items.filter(t=>timed(t.kind)&&t.day===day).sort(compare)
export function pending(items:Entry[],kind:Kind,day:string){
  return items.filter(t=>t.kind===kind && (t.done?t.done===day:t.day<=day))
    .sort((a,b)=>Number(!!a.done)-Number(!!b.done)||a.day.localeCompare(b.day))
}
export const related=(a:Entry,b:Entry)=>a.id!==b.id && (b.kind==='Person'?a.person===b.id||a.members.includes(b.id):b.kind==='Project'?a.project===b.id:false)
export function remove(items:Entry[],key:string){
  return items.filter(t=>t.id!==key).map(t=>({...t,person:t.person===key?'':t.person,project:t.project===key?'':t.project,members:t.members.filter(m=>m!==key)}))
}
export function draft(kind:Kind,day:string,opts:Partial<Entry>={}):Entry{
  return {id:crypto.randomUUID(),kind,title:'',details:'',day,time:'09:00',minutes:30,area:kind==='Follow-up'?'People':'Delivery',person:'',project:'',members:[],done:'',status:'On track',role:'',photo:'',...opts}
}
export function sample(day:string):Data{
  const items:Entry[]=[]
  function add(kind:Kind,title:string,opts:Partial<Entry>={}){
    const item=draft(kind,day,{title,...opts})
    items.push(item)
    return item.id
  }
  const person=(title:string,role:string,photo:string)=>add('Person',title,{role,photo})
  const maya=person('Maya Chen','Senior Software Engineer','maya')
  const alex=person('Alex Morgan','Backend Engineer','alex')
  const sara=person('Sara Patel','Product Manager','sara')
  const james=person('James Wilson','Staff Engineer','james')
  const nina=person('Nina Brooks','Frontend Engineer','nina')
  const oliver=person('Oliver Lee','Engineering Lead','oliver')
  const api=add('Project','API migration',{status:'At risk',day:shift(day,5),details:'The partner team has not confirmed the cutover window. Agree on fallback criteria before moving production traffic.'})
  const onb=add('Project','Onboarding revamp',{day:shift(day,18),details:'Reduce time to first successful setup. Review the prototype with Support.'})
  const rel=add('Project','Platform reliability',{day:shift(day,22),details:'Prioritize the two largest sources of after-hours alerts.'})
  add('Task','Review API migration rollout plan',{project:api,details:'Check the rollback procedure and confirm the owner for each phase with James.'})
  add('Task','Prepare for Maya’s growth conversation',{area:'People',person:maya,details:'Bring examples from her design reviews and discuss taking the lead on the next RFC.'})
  add('Task','Finalize quarterly engineering goals',{area:'Strategy',details:'Confirm priorities with Product and share the draft for review.'})
  add('Task','Review incident action items',{area:'Technical',project:rel,details:'Check the owners of the alerting and runbook changes.'})
  add('Task','Share weekly delivery update',{area:'Delivery',done:day})
  add('Task','Outline team retrospective',{area:'Culture',day:shift(day,1)})
  add('Task','Confirm pilot scope with Support',{area:'Stakeholders',project:onb,day:shift(day,2)})
  add('Follow-up','Send feedback on the design doc',{person:alex,day:shift(day,-1),details:'Review the revised caching plan before Alex starts implementation.'})
  add('Follow-up','Confirm onboarding scope',{person:sara,project:onb,area:'Delivery'})
  add('Follow-up','Schedule a career check-in',{person:nina,day:shift(day,1)})
  add('Meeting','Team standup',{time:'09:30',minutes:15,members:[alex,maya,james,nina,oliver],details:'Delivery risks, blockers and support needed.'})
  add('1:1','1:1 with Maya Chen',{time:'11:00',person:maya,details:'What project would you like to own next?\nDiscuss feedback from the last design review.'})
  add('Meeting','Product & engineering sync',{time:'13:30',minutes:45,members:[sara,oliver],project:onb,details:'Align on scope for the onboarding pilot.'})
  add('1:1','1:1 with Alex Morgan',{time:'15:00',person:alex,details:'Review incident follow-ups and on-call load.'})
  add('1:1','1:1 with Nina Brooks',{time:'10:30',person:nina,day:shift(day,1)})
  add('1:1','1:1 with Maya Chen',{person:maya,day:shift(day,-7),details:'Maya wants more experience leading design discussions. Look for a cross-team project.'})
  add('Meeting','Migration readiness review',{time:'14:00',day:shift(day,1),members:[alex,james],project:api})
  add('Note','Growth conversation ideas',{person:maya,area:'People',day:shift(day,-2),details:'Offer Maya the opportunity to facilitate the next design review. Agree on coaching and a follow-up date.'})
  add('Note','Rollout checklist',{project:api,area:'Technical',details:'Confirm monitoring coverage, rollback criteria and support rotation.'})
  return {name:'Jordan',items}
}
