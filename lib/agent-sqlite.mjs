import {workerData,parentPort} from 'node:worker_threads';
import {DatabaseSync} from 'node:sqlite';
const {path,sql,query}=workerData;
const db=new DatabaseSync(path,{readOnly:true,allowExtension:false});
try{
 db.exec('PRAGMA query_only = ON; PRAGMA trusted_schema = OFF;');
 const rows=db.prepare('SELECT * FROM ('+sql+') LIMIT 20').all(query);
 parentPort.postMessage(JSON.stringify(rows,(_,v)=>v instanceof Uint8Array?'[二进制]':v).slice(0,4000));
}finally{db.close()}
