import assert from 'node:assert/strict';
export async function verify({tab,check,app}) {
  const csvPage=async()=>{
    const page=await tab('owner');
    await page.goto(app+'/admin/hyresgaster/import',{waitUntil:'networkidle'});
    await page.locator('#csv:not(:disabled)').waitFor();
    return page;
  };
  const preview=async(p,count)=>{
    await p.getByRole('button',{name:'2. Förhandsgranska',exact:true}).click();
    await p.getByText('Förhandsgranskning klar: '+count+' rader.',{exact:true}).waitFor({timeout:30000});
    await p.getByText(/Inga körbara rader/).waitFor();
  };
  await check('K25',async()=>{
    const p=await csvPage();
    const raw='NamnA;NamnB;Objekt;Start;Hyra\nProv;Test;QA_BAD;2027-01-01;fel';
    await p.locator('#csv').fill(raw);
    await p.locator('#map-firstName').selectOption('NamnB');
    await p.locator('#map-lastName').selectOption('NamnA');
    const values=()=>p.locator('select[id^="map-"]').evaluateAll(els=>els.map(e=>[e.id,e.value]));
    const before=await values();
    assert.equal(before.length,16);
    await preview(p,1);
    await p.locator('#csv').scrollIntoViewIfNeeded();
    assert.deepEqual(await values(),before);
    await p.locator('#csv').fill(raw.replace('QA_BAD','QA_BAD2'));
    await p.getByText(/Innehållet har ändrats/).waitFor();
    assert.deepEqual(await values(),before);
  });
  await check('K60',async()=>{
    const p=await csvPage();
    const header=['firstName','lastName','unitNumber','contractStartDate','rent'];
    const quote=row=>row.map(x=>'"'+x+'"').join(';');
    const rows=Array.from({length:500},(_,i)=>{
      const row=['QA'+i,'Test','QA_BAD','2027-01-01','fel'];
      row[1]+='x'.repeat(1497-quote(row).length);
      return quote(row);
    });
    const data=[quote(header),...rows].join('\r\n');
    const upload=async(name,buffer)=>{
      assert.ok(buffer.length<=750000);
      await p.locator('#csv-file').setInputFiles({name,buffer,mimeType:'text/csv'});
    };
    await upload('qa.csv',Buffer.from(data));
    await p.getByText(/Koppla dina kolumner \(500 datarader\)/).waitFor();
    await preview(p,500);
    const buttons=p.getByRole('button',{name:/Ladda ner felaktiga rader · del/});
    const count=await buttons.count();
    assert.ok(count>=2);
    const files=[];
    for(let i=0;i<count;i++){
      const [d]=await Promise.all([p.waitForEvent('download'),buttons.nth(i).click()]);
      const chunks=[];
      for await(const chunk of await d.createReadStream()) chunks.push(chunk);
      files.push([d.suggestedFilename(),Buffer.concat(chunks)]);
      await d.delete();
    }
    const restored=[];
    for(const [name,buffer] of files){
      await upload(name,buffer);
      const n=buffer.toString().trim().split(/\r?\n/).length-1;
      await p.getByText('Koppla dina kolumner ('+n+' datarader)',{exact:true}).waitFor();
      const mapped=await p.locator('form:has(#csv) input[name="csv"]').inputValue();
      const [h,...part]=mapped.split(/\r?\n/);
      assert.equal(h,quote(header));
      assert.equal(part.length,n);
      restored.push(...part);
    }
    assert.ok(restored.length===rows.length && restored.every((r,i)=>r===rows[i]));
  });
  const start=async()=>{
    const p=await tab('owner');
    await p.goto(app+'/admin/ansokningar?sidstorlek=10',{waitUntil:'networkidle'});
    const s=p.locator('section[aria-label="Jämför ansökningar"]');
    const open=s.getByRole('button',{name:/Jämför ansökningar på/});
    await open.click();
    const boxes=s.getByRole('checkbox');
    await boxes.first().waitFor();
    assert.equal(await boxes.count(),10);
    const refs=async()=>s.locator('label').evaluateAll(labels=>labels.map(l=>l.textContent.split('Ansökningsreferens: ').pop()));
    const ids=await refs();
    assert.ok(ids.every((id,i)=>id.endsWith('-cmp'+String(i+1).padStart(2,'0'))));
    const show=async(indices)=>{
      for(const i of indices) await boxes.nth(i).check();
      await s.getByRole('button',{name:/Visa jämförelse/}).click();
      const cards=s.locator('article');
      await cards.first().waitFor();
      assert.equal(await cards.count(),indices.length);
      for(const [pos,i] of indices.entries()){
        const card=cards.nth(pos);
        assert.equal(await card.locator('h3').innerText(),(i<2?'Dubbel':'Test'+(i+1))+' Jämför');
        assert.ok((await card.innerText()).includes('Ansökningsreferens: '+ids[i]));
        assert.ok((await card.locator('a').getAttribute('href')).startsWith('/admin/ansokningar/'+ids[i]+'?'));
      }
    };
    return {p,s,open,boxes,show,refs,ids};
  };
  await check('K113',async()=>{
    const {p,s,open,boxes,show,refs}=await start();
    await show([0,1,2,3]);
    assert.ok(await boxes.nth(4).isDisabled());
    await p.getByRole('link',{name:'Nästa',exact:true}).click();
    await p.waitForURL(u=>u.searchParams.get('sida')==='2');
    await open.click();
    await boxes.first().waitFor();
    assert.equal(await boxes.count(),2);
    assert.equal(await s.locator('input:checked,article').count(),0);
    assert.ok((await refs()).every((id,i)=>id.endsWith('-cmp'+(11+i))));
    await boxes.first().check(); await boxes.last().check();
    await s.getByRole('button',{name:/Visa jämförelse/}).click();
    await s.locator('article').nth(1).waitFor();
    assert.deepEqual(await s.locator('article h3').allTextContents(),['Test11 Jämför','Test12 Jämför']);
  });
  await check('K114',async()=>{
    const {s,boxes,show}=await start();
    await show([0,1]);
    await boxes.first().uncheck();
    assert.equal(await s.locator('article').count(),0);
    await boxes.nth(1).uncheck();
    await show([2,3]);
  });
  await check('K115',async()=>{
    const {ids,show,boxes}=await start();
    assert.notEqual(ids[0],ids[1]);
    for(const i of [0,1]) {
      const label=await boxes.nth(i).locator('..').innerText();
      assert.ok(label.includes('Dubbel Jämför')&&label.includes('Ansökningsreferens: '+ids[i]));
    }
    await show([0,1]);
  });
}
