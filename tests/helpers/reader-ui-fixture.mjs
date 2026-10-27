export const readerUiHtml=`<html><head><link rel="stylesheet" href="/src/app/globals.css"/><link rel="stylesheet" href="/src/app/reader.css"/><link rel="stylesheet" href="/src/app/reader-tablet.css"/><link rel="stylesheet" href="/src/app/reader-annotations.css"/><link rel="stylesheet" href="/src/app/reader-workspace.css"/><link rel="stylesheet" href="/src/app/ui-modes.css"/></head><body><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import RoomBookReader from '/src/components/reader/RoomBookReader.tsx';import MusicProvider from '/src/components/music/MusicProvider.tsx';import {EpubCFI} from 'epubjs';window.CFI=EpubCFI;
if(window.readerFixture)createRoot(document.querySelector('#root')).render(React.createElement(MusicProvider,null,React.createElement(RoomBookReader,{userId:window.readerFixture.userId,book:window.readerFixture.book,state:'reading',seconds:0,connection:'connected',onRest:async()=>{},onResume:async()=>{},onExit:()=>{},registerDocument:()=>()=>{},pageSound:false})));
</script></body></html>`;
export const readerUiDependencies={include:['react-dom','next/dynamic','next/link','next/navigation','lucide-react']};
export async function proxyReaderApi(page,context,server,network={offline:false}){await page.route('**/api/**',async route=>{
 if(network.offline)return route.abort('internetdisconnected');
 const request=route.request(),url=new URL(request.url()),response=await context.request.fetch(server.base+url.pathname+url.search,{method:request.method(),headers:{origin:server.base,'content-type':'application/json'},...(request.postData()?{data:request.postData()}:{}),failOnStatusCode:false});await route.fulfill({response});
});}
