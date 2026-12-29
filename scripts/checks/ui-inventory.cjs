// Run from the repository root. Inventories markup only, never service data.
const fs=require('node:fs')
const path=require('node:path')
const ts=require('typescript')
const stats={}
const icons=new Set(Array.from(fs.readFileSync('app/UI/icons.ts','utf8').matchAll(/"([^"]+)": \{/g),m=>m[1]))
function scan(file) {
  if(fs.statSync(file).isDirectory()){
    for(const entry of fs.readdirSync(file))scan(path.join(file,entry))
    return
  }
  if(!file.endsWith('.tsx'))return
  const key=file.split(path.sep)[2]
  const row=stats[key]??={lists:0,settings:0,empty:0,manual:0,actions:0,noTitle:0}
  const tree=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
  function inspect(node){
    if(ts.isCallExpression(node)&&node.expression.getText(tree)==='getIcon'&&node.arguments.length){
      const arg=node.arguments[0]
      const key=ts.isAsExpression(arg)?arg.expression:arg
      if(ts.isStringLiteral(key)&&!icons.has(key.text))console.error('Chybí ikona',file,key.text)
    }
    if(ts.isJsxSelfClosingElement(node)||ts.isJsxOpeningElement(node)){
      const tag=node.tagName.getText(tree)
      const props=new Map(node.attributes.properties.filter(ts.isJsxAttribute).map(a=>[a.name.getText(tree),a.initializer?.getText(tree)]))
      if(tag==='ListView'||tag==='PaymentList'){
        row.lists++
        if(tag==='PaymentList'||props.has('onColumnSettings')||props.has('settingsKey'))row.settings++
        else if(props.get('rows')==='{'+'[]'+'}')row.empty++
        else console.error('Prověřit sloupce',file,tree.getLineAndCharacterOfPosition(node.getStart(tree)).line+1)
      }
      if(tag==='table')row.manual++
      if(tag==='button'&&props.get('className')?.includes('common-actions__btn')){
        row.actions++
        if(!props.has('title'))row.noTitle++
      }
    }
    ts.forEachChild(node,inspect)
  }
  inspect(tree)
}
scan('app/modules')
console.table(stats)
