import {imageReferences} from '../shared/mediaPolicy.js';

const now=()=>new Date().toISOString();
function bad(message,status=400){const e=new Error(message);e.status=status;throw e;}
export const tokenPattern=/^[0-9a-f]{64}$/i;
export async function digest(token){const bytes=new TextEncoder().encode(token);return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');}
export function newToken(){return [...crypto.getRandomValues(new Uint8Array(32))].map(b=>b.toString(16).padStart(2,'0')).join('');}
export function publicUrl(env,token,route='s'){const base=String(env.PUBLIC_SITE_URL||'https://noodl-flashcards.sire-e.chatgpt.site').replace(/\/+$/,'');if(!/^https:\/\/[\w.-]+(?::\d+)?$/i.test(base))bad('PUBLIC_SITE_URL must be a trusted HTTPS origin',503);return `${base}/${route}/${token}`;}
export async function listDeckShares(env,owner){
 const rows=(await env.DB.prepare(`SELECT s.id,s.deck_id,s.created_at,s.expires_at,s.revoked_at,d.title FROM deck_shares s JOIN decks d ON d.id=s.deck_id AND d.owner_id=s.owner_id WHERE s.owner_id=? ORDER BY s.created_at DESC LIMIT 100`).bind(owner).all()).results;
 return {shares:rows.map(r=>({id:r.id,deckId:r.deck_id,deckTitle:r.title,createdAt:r.created_at,expiresAt:r.expires_at,revokedAt:r.revoked_at,active:!r.revoked_at&&r.expires_at>now()}))};
}
export async function createDeckShare(env,owner,args){
 if(typeof args.deckId!=='string'||!args.deckId)bad('deckId required');
 const deck=await env.DB.prepare('SELECT id,title FROM decks WHERE id=? AND owner_id=? AND deleted_at IS NULL').bind(args.deckId,owner).first();if(!deck)bad('Deck not found',404);
 const days=args.expiresDays===undefined?30:args.expiresDays;
 if(!Number.isInteger(days)||days<1||days>90)bad('expiresDays must be an integer from 1 to 90');
 const token=newToken(),tokenHash=await digest(token),id=crypto.randomUUID(),date=now(),expires=new Date(Date.now()+days*86400000).toISOString();
 // Creating a replacement link revokes earlier links for this deck. A leaked old link stops working.
 await env.DB.batch([
  env.DB.prepare('UPDATE deck_shares SET revoked_at=? WHERE owner_id=? AND deck_id=? AND revoked_at IS NULL').bind(date,owner,deck.id),
  env.DB.prepare('INSERT INTO deck_shares(id,owner_id,deck_id,token_hash,created_at,expires_at,revoked_at) VALUES(?,?,?,?,?,?,NULL)').bind(id,owner,deck.id,tokenHash,date,expires)
 ]);
 return {shareId:id,deckId:deck.id,title:deck.title,url:publicUrl(env,token),expiresAt:expires,readOnly:true,oldLinksRevoked:true};
}
export async function revokeDeckShare(env,owner,args){
 if(typeof args.shareId!=='string'||!args.shareId)bad('shareId required');
 const row=await env.DB.prepare('SELECT id,revoked_at FROM deck_shares WHERE owner_id=? AND id=?').bind(owner,args.shareId).first();if(!row)bad('Share not found',404);
 if(!row.revoked_at)await env.DB.prepare('UPDATE deck_shares SET revoked_at=? WHERE id=? AND owner_id=? AND revoked_at IS NULL').bind(now(),row.id,owner).run();
 return {revoked:true,shareId:row.id};
}
async function publicShare(env,token){
 if(!tokenPattern.test(token))bad('Share link invalid or expired',404);
 const h=await digest(token);
 const row=await env.DB.prepare(`SELECT s.owner_id,s.deck_id,d.title,d.description,d.revision,d.updated_at FROM deck_shares s JOIN decks d ON d.id=s.deck_id AND d.owner_id=s.owner_id WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND d.deleted_at IS NULL`).bind(h,now()).first();
 if(!row)bad('Share link invalid or expired',404);
 const cardRows=(await env.DB.prepare('SELECT id,position,content_json FROM cards WHERE owner_id=? AND deck_id=? ORDER BY position').bind(row.owner_id,row.deck_id).all()).results;
 const cards=cardRows.map(x=>({id:x.id,position:x.position,...JSON.parse(x.content_json)}));
 return {owner:row.owner_id,deck:{title:row.title,description:row.description,revision:row.revision,updatedAt:row.updated_at,cards}};
}
export async function getSharedDeck(env,token){
 const {deck}=await publicShare(env,token);
 // Never return owner ID, folders, account media directory, review history, or operation receipts.
 return {deck,readOnly:true,updatedAt:deck.updatedAt};
}
export async function serveSharedImage(env,token,mediaId){
 if(!/^[0-9a-f-]{36}$/i.test(mediaId))bad('Image not found',404);
 const {owner,deck}=await publicShare(env,token);
 // The token grants ONLY images actually referenced by this live shared deck.
 if(!deck.cards.some(c=>imageReferences(c).some(r=>r.assetId===mediaId)))bad('Image not found in shared deck',404);
 return servePublicImage(env,owner,mediaId);
}
export async function servePublicImage(env,owner,mediaId){
 const row=await env.DB.prepare(`SELECT storage_key,mime FROM media WHERE id=? AND owner_id=? AND status='approved'`).bind(mediaId,owner).first();
 if(!row||!['image/png','image/jpeg','image/webp'].includes(row.mime))bad('Image unavailable',404);
 const object=await env.MEDIA.get(row.storage_key);if(!object)bad('Image unavailable',404);
 return new Response(object.body,{headers:{'Content-Type':row.mime,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'"}});
}
