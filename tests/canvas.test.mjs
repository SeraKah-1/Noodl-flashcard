import test from 'node:test';import assert from 'node:assert/strict';
import {place,overlaps,move,bounds} from '../shared/canvasLogic.js';
import {validateCanvasContent,patched} from '../worker/canvas.js';
const b=(id,more={})=>({id,type:'note',title:id,x:0,y:0,width:300,height:200,...more});
test('placement avoids overlap',()=>{const a=b('a'),c=place(b('c'),[a]);assert.equal(overlaps(a,c),false);assert.equal(place(b('d'),[a],{mode:'right_of',anchorId:'a'}).x,340);});
test('negative coordinates and group movement',()=>{assert.equal(bounds([b('a',{x:-200})]).x,-200);const g=b('g',{type:'group'}),c=b('c',{groupId:'g'});assert.equal(move([g,c],'g',100,200)[1].x,100);assert.throws(()=>move([g,{...c,locked:true}],'g',100,200));});
test('empty canvas and invalid links',()=>{assert.equal(validateCanvasContent({blocks:[],edges:[]}).blocks.length,0);assert.throws(()=>validateCanvasContent({blocks:[b('a')],edges:[{from:'a',to:'missing'}]}));});
test('unsafe Mermaid blocked',()=>assert.throws(()=>validateCanvasContent({blocks:[b('a',{type:'mermaid',code:'%%{init: {securityLevel: "loose"}}%%\nflowchart TD\nA-->B'})],edges:[]})));
test('patch deletes attached edges',()=>{const d=validateCanvasContent({blocks:[b('a'),b('c')],edges:[{from:'a',to:'c'}]});assert.equal(patched(d,[{op:'remove_block',blockId:'a'}]).content.edges.length,0);assert.throws(()=>patched(d,[{op:'add_block',block:b('a')}]))});
