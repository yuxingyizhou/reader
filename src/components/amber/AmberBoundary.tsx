'use client';
import {Component} from 'react';
import type {ReactNode} from 'react';

/** A failed optional 3D chunk must leave the collection, poster and notes usable. */
export default class AmberBoundary extends Component<{children:ReactNode},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 render(){return this.state.failed?<p className="amber-loading" role="status">三维视图暂时无法加载，仍可查看预览和笔记。</p>:this.props.children;}
}
