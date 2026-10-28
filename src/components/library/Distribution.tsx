'use client';
import styles from './report.module.css';
export function Distribution({title,rows,onSelect}:{title:string;rows:{label:string;count:number|null}[];onSelect?:(label:string)=>void}){
 const max=Math.max(1,...rows.map(r=>r.count||0));
 return <section className={styles.chart}><h3>{title}</h3>{rows.length?<ol className={styles.bars}>{rows.map(r=><li key={r.label}>{onSelect?<button onClick={()=>onSelect(r.label)}><span>{r.label}</span><b>{r.count??'—'}</b></button>:<div><span>{r.label}</span><b>{r.count??'—'}</b></div>}<span className={styles.track} aria-hidden="true"><i style={{width:`${(r.count||0)/max*100}%`}}/></span></li>)}</ol>:<p className={styles.muted}>暂无数据</p>}</section>;
}
