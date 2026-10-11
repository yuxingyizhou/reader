'use client';
import {useEffect,useState} from 'react';
export default function AuthCallback(){const [message,setMessage]=useState('正在检查账户配置…');useEffect(()=>{history.replaceState(null,'',location.pathname);setMessage('邮件注册与恢复尚未开放。请用管理员创建的邮箱和密码登录；如需恢复密码，请联系管理员。');},[]);return <main className="shelf-main"><h1>账户确认</h1><p>{message}</p><a className="button primary" href="/">返回书房登录</a></main>;}
