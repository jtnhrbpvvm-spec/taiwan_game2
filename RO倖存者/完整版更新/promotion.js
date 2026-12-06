/* Local single-player promotion: first job cap -> permanent second job. */
function offlineJobNeed(job, level) {
  return vh(level) * (Ie(job).rank === 2 ? 2 : 1);
}

function offlinePromotionOptions(character) {
  if (!character || character.dev || (Ie(character.job).rank ?? 1) !== 1 || character.jobLevel < Wi(character.job)) return [];
  const choices = sr(character.job);
  return character.promotion ? choices.filter(job => job.id === character.promotion) : choices;
}

function offlineCommitPromotion(character, jobId) {
  if (!offlinePromotionOptions(character).some(job => job.id === jobId)) return false;
  const from = character.job;
  character.job = jobId;
  character.jobLevel = 1;
  character.jobExp = 0;
  character.offlinePromotion = {from, to:jobId, at:Date.now(), jobExpMultiplier:2};
  delete character.promotion;
  delete character.spec;
  if (!zm(jobId, character.look.gender, character.look.cloth)) character.look = {...character.look, cloth:0};
  io(character);
  return true;
}

function offlineChoosePromotion(base, gender, allowLater = true, character = null) {
  return new Promise(resolve => {
    const layer = document.createElement('section');
    layer.className = 'offline-promotion';
    layer.setAttribute('role','dialog');layer.setAttribute('aria-modal','true');
    layer.setAttribute('aria-labelledby','offline-promotion-title');
    const card = document.createElement('div');card.className = 'offline-promotion-card';layer.append(card);
    const title = document.createElement('h2');title.id = 'offline-promotion-title';title.textContent = 'Job 滿等：選擇二轉職業';card.append(title);
    const info = document.createElement('p');info.textContent = '轉職後 Job 回到 1 級，每級所需職業經驗加倍；Base 等級、裝備及一轉天賦保留。';card.append(info);
    const choices = document.createElement('div');choices.className = 'offline-promotion-choices';card.append(choices);
    const actions = document.createElement('div');actions.className = 'offline-promotion-actions';card.append(actions);
    const previousFocus = document.activeElement;
    const finish = result => {layer.remove();previousFocus?.focus?.();resolve(result);};
    const select = job => {
      choices.hidden = true;actions.replaceChildren();title.textContent = '確認轉職為' + Ta(job,gender);
      info.textContent = '轉職後無法反悔，不能改選另一個二轉職業。Job 將回到 1 級、職業經驗歸零；之後每級所需職業經驗為原本的 2 倍。確定要轉職嗎？';
      const back = document.createElement('button');back.type='button';back.textContent='返回重選';
      back.onclick = () => {layer.remove();offlineChoosePromotion(base,gender,allowLater,character).then(resolve);};
      const confirm = document.createElement('button');confirm.type='button';confirm.className='primary';confirm.textContent='確認轉職';
      confirm.onclick = () => {confirm.disabled=true;finish(job);};actions.append(back,confirm);back.focus();
    };
    for (const job of sr(base.id)) {
      const button = document.createElement('button');button.type='button';button.className='offline-promotion-choice';
      const image = document.createElement('img');image.alt=Ta(job,gender);image.src=re.icons.get('job_'+(job.id==='bard'&&gender==='f'?'dancer':job.id))??'';
      const name = document.createElement('strong');name.textContent=Ta(job,gender);
      const description = document.createElement('span');description.textContent=job.desc;
      button.append(image,name,description);button.onclick=()=>select(job);choices.append(button);
      if (character) {
        const canvas=document.createElement('canvas');canvas.width=200;canvas.height=180;canvas.setAttribute('aria-hidden','true');button.insertBefore(canvas,name);
        const look={...character.look};if(!zm(job.id,look.gender,look.cloth))look.cloth=0;
        Ia(job.id,look,Qs(character)).then(sheets=>{
          if(!layer.isConnected)return;
          const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;Ui(ctx,sheets,'idle',0,0,100,155,2);
        }).catch(()=>canvas.remove());
      }
    }
    if (allowLater) {
      const later=document.createElement('button');later.type='button';later.textContent='暫不轉職';later.onclick=()=>finish(null);actions.append(later);
    }
    layer.addEventListener('keydown',event=>{
      event.stopPropagation();
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();}
      if(event.key==='Tab'){
        const buttons=[...layer.querySelectorAll('button')].filter(b=>!b.disabled&&!b.closest('[hidden]'));
        const index=buttons.indexOf(document.activeElement),next=(index+(event.shiftKey?-1:1)+buttons.length)%buttons.length;
        event.preventDefault();buttons[next]?.focus();
      }
    });
    document.body.append(layer);choices.querySelector('button')?.focus();
  });
}

async function offlineMaybePromote(id) {
  const character=it(id),options=offlinePromotionOptions(character);
  if(!options.length)return false;
  // Old castle-story promotions already had their choice confirmed.
  const selected=character.promotion ? options[0] : await offlineChoosePromotion(Ie(character.job),character.look.gender,true,character);
  if(!selected)return false;
  const latest=it(id);
  if(!offlineCommitPromotion(latest,selected.id))return false;
  await window.__offlineSave?.flush();
  return true;
}
