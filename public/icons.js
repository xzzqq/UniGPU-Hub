const paths={
 home:'M3 4a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v6H3z M14 3h6a1 1 0 0 1 1 1v6h-7z M3 14h7v7H4a1 1 0 0 1-1-1z M14 14h7v6a1 1 0 0 1-1 1h-6z',
 node:'M4 3h16a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z M4 14h16a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1Z M7 6.5h.1M7 17.5h.1M16 6.5h2M16 17.5h2',
 cluster:'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
 lab:'m12 2 9 5v10l-9 5-9-5V7z M3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
 model:'m12 2 9 5v10l-9 5-9-5V7z M12 2v6m-9 9 5-3m13 3-5-3m-8-4 4-2 4 2v4l-4 2-4-2z',
 app:'M3 4h7v7H3zM4 15h6v6H4zM14 15h7v6h-7z M17.5 3v8M14 7h7',
 book:'M3 5q4-3 9 0 5-3 9 0v15q-5-3-9 0-5-3-9 0zM12 5v15',
 bill:'M5 2h14v20l-3.5-2.5L12 22l-3.5-2.5L5 22z M9 7h6M9 11h6m-6 4h3',
 key:'M14 14A6 6 0 1 0 10 10L3 17v4h4v-3h3v-2zM16 8h.01',
 org:'M15 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M12.5 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM16 3a4 4 0 0 1 0 8m1 3q5 0 5 6',
 audit:'M12 2l8 3v7q0 6-8 10-8-4-8-10V5zM8 12l3 3 5-6',
 settings:'M10 3l.4-1h3.2l.7 2.3 2 .9 2.4-.9 2.1 2.6-1.2 2.2.6 1.8 2 .8-.3 3.1-2.4.7-1.1 1.8.5 2.1-2.7 1.7-1.8-1.4-2.3.4-1 2H8.4l-.6-2.4-1.8-1-2.2.4-1.6-2.8 1.5-1.7-.3-2-2-1 .5-3.1 2.4-.6 1.1-1.8-.4-2.1 2.7-1.6 1.8 1.4z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 4 2.8q-1 .4-1 2.2m0 3h.01',
 menu:'M3 5h18M3 12h18M3 19h18',
 collapse:'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM9 4v16',
 search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
 bell:'M5 10a7 7 0 1 1 14 0v4l2 3H3l2-3zM10 20q2 2 4 0',
 down:'m6 9 6 6 6-6',right:'m9 6 6 6-6 6',arrow:'M4 12h16m-6-6 6 6-6 6',back:'M20 12H4m6 6-6-6 6-6',
 refresh:'M20 10a8 8 0 0 0-14-4L3 9m0-5v5h5M4 14a8 8 0 0 0 14 4l3-3m0 5v-5h-5',
 plus:'M5 12h14M12 5v14',close:'m6 6 12 12M6 18 18 6',check:'m4 13 5 5L20 6',
 chip:'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
 wallet:'M20 8H5a2.5 2.5 0 0 1 0-5h12v5M2.5 5.5V19a2 2 0 0 0 2 2H20V8M21 12h-5a2.5 2.5 0 1 0 0 5h5z',
 pulse:'M2 12h5l3-8 4 16 3-8h5',
 download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
 copy:'M8 8h12v13H8z M4 16V3h12',external:'M14 3h7v7M21 3 10 14M11 5H4v15h15v-7',
 log:'M10 4H4v16h6M9 12h12m-5-5 5 5-5 5',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 6v6l4 2',
 db:'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0ZM4 6v12a8 3 0 1 0 16 0V6M4 12c0 4 16 4 16 0',
 bars:'M4 20v-6m5 6V9m6 11V4m5 16V7'
};
function icon(key,size=18){
 return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key]||paths.lab}"/></svg>`;
}
