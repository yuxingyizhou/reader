export function betterContent(a,b){
 if(!a?.value)return false
 if(!b?.value)return true
 if(Boolean(a.truncated)!==Boolean(b.truncated)&&Math.min(a.value.length,b.value.length)>1200)return !a.truncated
 return a.value.length>b.value.length
}
