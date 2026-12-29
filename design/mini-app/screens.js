const paths = {
  trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  back:'M20 12H4m7-7-7 7 7 7',
  retry:'M3 10a9 9 0 1 1 1 7M3 4v6h6',
  settings:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',
  spinner:'M21 12a9 9 0 1 1-9-9',
  clock:'M12 3a9 9 0 1 0 .01 0M12 7v5l3 2',
  offline:'M3 3l18 18M2 9q2-2 5-2m3-1q7-1 12 3M5 13q3-3 7-2m4 1 3 1M9 17q3-2 6 0m-3 3h.1',
  alert:'M10 5q2-4 4 0l8 14q1 2-2 2H4q-3 0-2-2zM12 10v4m0 3v.1',
  history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2',
  send: 'M12 20V4m-7 7 7-7 7 7',
  info: 'M12 3a9 9 0 1 0 .01 0M12 11v5m0-9v.3',
  photo: 'M6 4h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V7q0-3 3-3M9 8a1.5 1.5 0 1 0 .01 0M5 19l5-5 2 2 5-6 4 5',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5m-3-13-4 16',
  swap: 'M3 8h17l-4-4M21 16H4l4 4',
  open: 'M5 19 19 5M8 5h11v11',
  edit: 'm4 16 12-12q1-1 2 0l2 2q1 1 0 2L8 20l-5 1zM14 6l4 4',
  good: 'M7 11v9H4v-9zM7 11l4-8q3 0 2.5 4l-.5 3h6q2.5 0 2 2.5l-1.5 6q-.5 1.5-2 1.5H7',
  bad: 'M7 13V4H4v9zM7 13l4 8q3 0 2.5-4l-.5-3h6q2.5 0 2-2.5l-1.5-6q-.5-1.5-2-1.5H7',
  star: 'm12 2 3.1 6.5 7 1-5.1 5 1.2 7-6.2-3.4-6.2 3.4 1.2-7-5.1-5 7-1z'
}
const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
const query = new URLSearchParams(location.search)
const names = {
  home:'Главная', filled:'Вопрос введён', keyboard:'Клавиатура', searching:'Поиск', waiting:'Разделы найдены',
  answer:'Ответ', long:'Длинный ответ', uncited:'Без источника', refusal:'Отказ', words:'Поиск по словам',
  empty:'Ничего не найдено', model:'Нет ответа модели', search:'Ошибка поиска', timeout:'Дольше минуты',
  offline:'Нет связи', restoring:'Восстановление', expired:'Срок истёк', limit:'Дневной лимит',
  closed:'Доступ закрыт', invalid:'Длинный вопрос', feed:'Лента', history:'История', favorites:'Избранное',
  'empty-history':'Пустая история', 'empty-favorites':'Пустое избранное', saved:'Сохранённый ответ',
  delete:'Удаление записи', clear:'Очистка истории', 'history-on':'Сохранение включено',
  'history-off':'Сохранение выключено', unsaved:'Ошибка сохранения', full:'История заполнена'
}
const widths = ['320','390','430','desktop']
const width = widths.includes(query.get('width')) ? query.get('width') :
  Object.hasOwn(names,query.get('screen')) ? 'auto' : '390'
const theme = query.get('theme')==='dark' ? 'dark' : 'light'
const palette = query.get('palette')==='tg' ? 'tg' : 'default'
const lang = query.get('lang')==='en' ? 'en' : 'ru'
const t = (ru,en) => lang==='ru' ? ru : en
const examples = t(
  ['Фото весит 8 МБ. Получится ли отправить его ссылкой?', 'Какой длины может быть callback_data?', 'Чем webhook отличается от getUpdates?'],
  ['Can I send an 8 MB photo by URL?', 'How long can callback_data be?', 'How does a webhook differ from getUpdates?']
)
const repo = 'https://github.com/No148/telegram-serverless-rag'
const docs = ['Sending files','sendPhoto','InputMediaPhoto','sendDocument','PhotoSize']
const url = title => 'https://core.telegram.org/bots/api#' + title.toLowerCase().replaceAll(' ','-')
const cite = (n,title=docs[n-1]) => `<a class="cite" href="${url(title)}" aria-label="${t('Источник','Source')} ${n}, ${title}">[${n}]</a>`
function field(label,value='',locked=false) {
  return `<div class="field"><textarea rows="2" aria-label="${label}" placeholder="${label}" ${locked?'disabled':''}>${value}</textarea>
    <button class="send" aria-label="${t('Отправить вопрос','Send question')}" ${locked||!value.trim()||value.length>1000?'disabled':''}>${icon('send')}</button></div><p class="error" role="alert" ${value.length>1000?'':'hidden'}>${t('Вопрос слишком длинный. Сократите его до 1000 знаков.','Your question is too long. Please keep it under 1,000 characters.')}</p>`
}
function home(name) {
  return `<div class="intro"><h1>${t('Ответы по Bot API','Bot API answers')}</h1>
    <p>${t('Короткие ответы со ссылками на официальную документацию','Short answers with links to the official documentation')}</p></div>
    ${field(t('Задайте вопрос по Bot API','Ask a question about the Bot API'),name==='invalid'?(examples[0]+' ').repeat(32).slice(0,1018):['filled','keyboard'].includes(name)?examples[0]:'',name==='closed')}
    ${name==='closed'?notice(t('Доступ сейчас ограничен, новые вопросы не принимаются. Попробуйте позже.','Access is limited right now, and new questions aren’t being accepted. Please try again later.'),'alert'):''}
    ${name==='closed'?'':`<aside>${icon('info')}<span>${t('Для поиска и ответа вопрос передаётся во внешний сервис Cloudflare Workers AI. Не отправляйте токены и личные данные. Проверяйте ответ по источникам.', 'Your question is sent to Cloudflare Workers AI for search and answer generation. Don’t send tokens or personal data. Check the answer against the sources.')}</span></aside>
    <aside>${icon('clock')}<span>${t('До 10 новых вопросов в сутки вместе с чатом. Вопрос и ответ хранятся на сервере бота сутки.','Up to 10 new questions a day, shared with the chat. The bot’s server keeps each question and answer for 24 hours.')}</span></aside>
    <aside>${icon('history')}<span>${t('Ответы сохраняются в облаке Telegram. Это можно отключить в настройках истории.','Answers are saved in Telegram’s cloud. You can turn this off in history settings.')}</span></aside>`}
    ${name==='keyboard'?keyboard():''}
    ${name==='closed'?'':`<h2>${t('Примеры вопросов','Example questions')}</h2>
    <div class="list">${examples.map((q,i)=>`<button data-example="${i}">${icon(['photo','code','swap'][i])}<span>${q}</span></button>`).join('')}</div>
    <div class="about-bot">${t('Документация: Bot API 10.5 на 28 декабря 2026 года','Documentation: Bot API 10.5 as of December 28, 2026')}<div><a href="${repo}">${t('Код на GitHub','Code on GitHub')}</a><a href="${repo}/blob/main/PRIVACY.md">${t('Какие данные хранятся','What data is stored')}</a></div></div>`}`
}
function reply(russian=false) {
  const choose=russian?(ru=>ru):t
  return choose(`<p><strong>Нет, по ссылке не получится</strong>: для фото предел 5&nbsp;МБ ${cite(1)}.</p>
    <p>Загрузите файл через <code>multipart/form-data</code>, там можно до 10&nbsp;МБ ${cite(1)}${cite(2)}.</p>`,
    `<p><strong>No, the limit for photos sent by URL is 5 MB</strong> ${cite(1)}.</p><p>Upload the file using <code>multipart/form-data</code> instead. That raises the limit to 10 MB ${cite(1)}${cite(2)}.</p>`)
}
function sources(items=docs.slice(0,2),heading=t('Источники','Sources')) {
  return `<h2>${heading}</h2>`+items.map((title,i)=>`<a class="source" href="${url(title)}"><span>[${i+1}]</span><span>${wrapType(title)}</span>${icon('open')}</a>`).join('')
}
function star(active=false) {
  return `<button aria-label="${active?t('Убрать из избранного','Remove from favorites'):t('Добавить в избранное','Add to favorites')}" aria-pressed="${active}" class="star">${icon('star')}</button>`
}
// Оценка есть только у ответа и отказа, младше суток. Поэтому у сохранённого ответа её нет
function rating(name) {
  if (!['answer','long','uncited','refusal','words','unsaved','full'].includes(name)) return ''
  const one=(kind,label)=>`<button data-rate aria-pressed="${name==='long'&&kind==='good'}">${icon(kind)}${label}</button>`
  return `<div class="rate" role="group" aria-label="${t('Оценка ответа','Rate this answer')}">${one('good',t('Полезно','Helpful'))}${one('bad',t('Не помогло','Not helpful'))}</div>`
}
const idleNote=t('Каждый вопрос рассматривается отдельно','Each question is answered independently')
const busyNote=t('Следующий вопрос можно отправить после ответа','You can send the next question after this answer')
function composer(value='',locked=false,busy=false) {
  return `<section ${busy?'data-busy':''}>${field(t('Новый вопрос','New question'),value,locked)}<p>${busy?busyNote:idleNote}</p></section>`
}
function notice(text,kind='info') {
  return `<div class="notice ${kind}" role="status">${icon(kind)}<span>${text}</span></div>`
}
function action(label,go,svg='') {
  return `<button data-go="${go}">${svg?icon(svg):''}${label}</button>`
}
const photoRu='Фото весит 8 МБ. Получится ли отправить его ссылкой?'
const longType='InlineQueryResultCachedMpeg4Gif'
const wrapType = text=>text.replace(longType,'InlineQueryResult<wbr>Cached<wbr>Mpeg4Gif')
const when=t('27 декабря, 12:00','Dec 27, 12:00')
const found=t('Найденные разделы','Matching sections')
function longReply() {
  return `<p>${t('Используйте','Use')} <code>${wrapType(longType)}</code> ${cite(1,longType)}.</p>
    <p>${t('Передайте идентификатор файла в поле','Pass the file ID in')} <code>mpeg4_file_id</code>. ${t('В поле','Set')} <code>type</code> ${t('укажите','to')} <code>mpeg4_gif</code>.</p>
    <pre tabindex="0" aria-label="${t('Пример JSON','JSON example')}">{
  <b>"type"</b>: <i>"mpeg4_gif"</i>,
  <b>"id"</b>: <i>"result_01"</i>,
  <b>"mpeg4_file_id"</b>: <i>"YOUR_CACHED_MPEG4_FILE_ID_FROM_TELEGRAM"</i>
}</pre>
    <p>${t('Полное описание полей','Full field reference')}</p>
    <a class="full" href="${url(longType)}">https://core.telegram.org/bots/api#<wbr>inlinequeryresult<wbr>cachedmpeg4gif</a>`
}
function result(name) {
  const all=sources(docs,found)
  const body=html=>`<div class="reply">${html}</div>`
  switch(name) {
    case 'searching': return notice(t('Ищем разделы документации…','Searching the documentation…'),'spinner')
    case 'waiting': return notice(t('Разделы найдены. Готовим ответ…','Found matching sections. Preparing an answer…'),'spinner')+all
    case 'long': return body(longReply())+sources([longType])
    case 'uncited': return body(t('Нет, для отправки по ссылке файл слишком большой.','No, the file is too large to send by URL.'))+
      notice(t('В ответе нет ссылок. Проверьте его по найденным разделам.','No sources were cited. Check the answer against these sections.'),'alert')+all
    case 'refusal': return body(t('В найденных разделах нет ответа. Ближайший раздел описывает отправку файлов','The matching sections don’t answer this question. The closest one covers sending files')+' '+cite(1)+'.')+
      sources(docs,t('Ближайшие разделы','Closest matches'))
    case 'words': return notice(t('Поиск по смыслу недоступен. Результат найден только по словам.','Semantic search is unavailable. Only keywords were matched.'))+
      body(`<span lang="en">Use <code>sendPhoto</code> ${cite(1,'sendPhoto')}.</span>`)+sources(['sendPhoto'])
    case 'empty': return body(t('Ничего не нашлось. Добавьте имя метода или код ошибки, например retry_after или 429.','Nothing found. Add a method name or error code, such as retry_after or 429.'))
    case 'model': return notice(t('Подготовить ответ не удалось. Проверьте найденные разделы.','We couldn’t generate an answer. Try the sections below.'),'alert')+all
    case 'search': return notice(t('Поиск не сработал. Попробуйте ещё раз.','Search failed. Please try again.'),'alert')+action(t('Отправить снова','Try again'),'searching','retry')
    case 'timeout': return notice(t('Ответа пока нет. Прошло больше минуты.','It’s been over a minute. The answer isn’t ready yet.'))+
      action(t('Проверить ответ','Check for an answer'),'waiting','retry')+all
    case 'limit': return notice(t('Общий лимит ответов бота на сегодня исчерпан. Он обновится в 00:00 UTC (07:00 по местному времени).','The bot’s shared answer limit for today is used up. It resets at 00:00 UTC (07:00 local time).'),'clock')+all
    default: return body(name==='saved'?'<div lang="ru">'+reply(true)+'</div>':reply())+sources()
  }
}
function question(name) {
  switch(name) {
    case 'words': return 'How do I send a photo?'
    case 'long': return t('Как вернуть сохранённую MPEG4-анимацию в ответе на inline-запрос?','How do I return a cached MPEG4 animation in an inline query?')
    case 'empty': return t('Как это?','How does that work?')
    case 'refusal': return t('Как долго хранится загруженное фото?','How long is an uploaded photo stored?')
    case 'saved': return photoRu
    default: return examples[0]
  }
}
function card(name) {
  const saved=name==='saved'
  const pending=['searching','waiting'].includes(name)
  const favorite=['answer','long','words','uncited','saved','unsaved','full'].includes(name)
  const edit=`<button data-edit>${icon('edit')}${t('Изменить вопрос','Edit question')}</button>`
  const actions=saved?`<div class="actions">${edit}${action(t('Удалить','Delete'),'delete','trash')}</div>`:edit
  return `<article data-state="${name}">
    <header>${saved?when:t('Ваш вопрос','Your question')}<p>${question(name)}</p></header>
    <div class="result">${result(name)}${rating(name)}</div>
    ${name==='unsaved'?notice(t('Не сохранено. Не удалось добавить ответ в историю.','Not saved. Couldn’t add this answer to your history.'),'alert')+
      `<div class="options">${action(t('Повторить','Retry'),'answer')}</div>`:''}
    ${name==='full'?notice(t('Не сохранено. В истории закончилось место. Удалите ненужные записи и повторите.','Not saved. Your history is full. Delete some entries, then try again.'),'alert')+
      `<div class="options">${action(t('Открыть историю','Open history'),'history')}${action(t('Повторить','Retry'),'answer')}</div>`:''}
    ${pending?'':`<footer>${actions}${favorite?star(saved):''}</footer>`}
  </article>`
}
function keyboard() {
  const rows=t(['йцукенгшщзхъ','фывапролджэ','ячсмитьбю'],['qwertyuiop','asdfghjkl','zxcvbnm'])
  return `<div class="keyboard" aria-hidden="true">${rows.map(row=>`<div>${[...row].map(letter=>`<span>${letter}</span>`).join('')}</div>`).join('')}
    <div><span>123</span><span>${t('Пробел','Space')}</span><span>${t('Ввод','Return')}</span></div></div>`
}
function content(name) {
  if (['home','filled','keyboard','closed','invalid'].includes(name)) return home(name)
  if (name==='feed') return card('words')+card('empty')+card('answer')+composer()
  if (name==='offline') return notice(t('Нет связи. Лента и черновик сохранены на этом экране.','You’re offline. Your questions and draft are still here.'),'offline')+card('words')+composer(examples[1],true)
  if (name==='restoring') return notice(t('Проверяем, готов ли ответ на последний вопрос…','Checking for an answer to your last question…'),'spinner')+composer()
  if (name==='expired') return notice(t('Срок хранения ответа истёк. Проверьте историю или задайте вопрос ещё раз.','This answer has expired. Check your history or ask again.'))+composer()
  if (name==='saved') return card('saved')
  if (name==='delete'||name==='clear') return confirmation(name)
  if (name.startsWith('history-')) return settings(name==='history-on')
  if (['history','favorites','empty-history','empty-favorites'].includes(name)) return historyView(name)
  return card(name)+composer('',false,['searching','waiting'].includes(name))
}
const back=t('Назад','Back')
const clearLabel=t('Очистить историю','Clear history')
const saveLabel=t('Сохранять историю','Save history')
const historyLabel=t('История','History')
function historyView(name) {
  const favorites=name.endsWith('favorites')
  const empty=name.startsWith('empty')
  const rows=[
    [when,photoRu,'Нет, по ссылке не получится: для фото предел 5 МБ…','saved'],
    [t('26 декабря, 18:32','Dec 26, 18:32'),question('words'),'Use sendPhoto [1].','words'],
    [t('26 декабря, 14:10','Dec 26, 14:10'),question('empty'),t('Ничего не нашлось. Добавьте имя метода…','Nothing found. Add a method name…'),'empty']
  ]
  const message=favorites?t('В избранном пока ничего нет','No favorites yet'):t('История пока пуста','No history yet')
  const help=favorites?t('Нажмите на звезду под ответом, чтобы добавить его сюда.','Tap the star below an answer to add it here.'):t('Здесь появятся ваши вопросы и ответы.','Your questions and answers will appear here.')
  return `<div class="title"><h1>${historyLabel}</h1><button data-go="history-on" aria-label="${t('Настройки истории','History settings')}">${icon('settings')}</button></div>
    <div class="tabs"><button aria-pressed="${!favorites}" data-go="${name==='empty-history'?name:'history'}">${t('Все','All')}</button>
      <button aria-pressed="${favorites}" data-go="${empty?'empty-favorites':'favorites'}">${t('Избранное','Favorites')}</button></div>
    ${empty?`<div class="blank">${icon(favorites?'star':'history')}<h2>${message}</h2><p>${help}</p></div>`:
      `<div class="list records">${rows.slice(0,favorites?1:rows.length).map(([date,q,answer,target])=>`<button data-go="${target}">
      <small>${date}${target==='saved'?icon('star'):''}</small><strong>${q}</strong><span>${answer}</span></button>`).join('')}</div>
      ${favorites?'':action(clearLabel,'clear','trash')}`}`
}
function settings(on) {
  return `<h1>${t('Настройки истории','History settings')}</h1>
    <button class="toggle" role="switch" aria-checked="${on}" data-go="${on?'history-off':'history-on'}">${saveLabel}<span></span></button>
    <aside>${icon('info')}<span>${t('Вопросы, ответы и избранное хранятся в облаке Telegram и доступны на ваших устройствах.','Your questions, answers and favorites are stored in Telegram’s cloud and available across your devices.')}</span></aside>
    <aside>${on?t('Новые ответы сохраняются автоматически.','New answers are saved automatically.'):t('Новые ответы не сохраняются. Прежние записи останутся в истории.','New answers won’t be saved. Existing entries will stay in your history.')}</aside>
    ${action(clearLabel,'clear','trash')}`
}
function confirmation(name) {
  const all=name==='clear'
  const label=all?t('Очистить историю?','Clear history?'):t('Удалить запись?','Delete entry?')
  const details=all?t('Все вопросы и ответы исчезнут из истории и избранного на всех устройствах.','All questions and answers will be removed from history and favorites on all your devices.'):t('Вопрос и ответ исчезнут из истории и избранного на всех устройствах.','This question and answer will be removed from history and favorites on all your devices.')
  return `<div inert>${all?historyView('history'):card('saved')}</div>
    <div class="shade"><div role="alertdialog" aria-label="${label}"><h2>${label}</h2><p>${details}</p>
    <div class="options">${action(t('Отмена','Cancel'),all?'history':'saved')}${action(all?t('Очистить','Clear'):t('Удалить','Delete'),all?'empty-history':'history')}</div></div></div>`
}
function navigation(name) {
  if(['saved','delete','clear','history-on','history-off','history','favorites','empty-history','empty-favorites'].includes(name)) {
    return action(back,['history','favorites','empty-history','empty-favorites'].includes(name)?'home':'history','back')
  }
  return action(historyLabel,'history','history')
}
function href(screen,language=lang) {
  const params=new URLSearchParams({screen,lang:language,theme,palette})
  if(width!=='auto') params.set('width',width)
  return '?'+params
}
function screen(name) {
  return `<main data-theme="${theme}" data-palette="${palette}" data-screen="${name}"><div class="safe"></div>
    <nav ${['delete','clear'].includes(name)?'inert':''}>${navigation(name)}<div class="langs">${['ru','en'].map(l=>`<button data-lang="${l}" aria-pressed="${lang===l}">${l.toUpperCase()}</button>`).join('')}</div></nav>
    ${content(name)}</main>`
}
function select(key,values,selected) {
  return `<select name="${key}" aria-label="${key}">${Object.entries(values).map(([v,label])=>`<option value="${v}" ${v===selected?'selected':''}>${label}</option>`).join('')}</select>`
}
document.body.dataset.width=width
document.documentElement.lang=lang
const current = query.get('screen')
if (Object.hasOwn(names,current)) {
  document.body.innerHTML = screen(current)
} else {
  document.body.className='gallery'
  document.body.innerHTML = `<form>
    ${select('lang',{ru:'RU',en:'EN'},lang)}
    ${select('theme',{light:'Светлая',dark:'Тёмная'},theme)}
    ${select('width',{'320':'320 px','390':'390 px','430':'430 px',desktop:'Desktop 480 × 700'},width)}
    <label><input type="checkbox" name="palette" value="tg" ${palette==='tg'?'checked':''}>Цвета Telegram</label>
  </form>`+Object.keys(names).map(name=>`<div><div><a href="${href(name)}">${names[name]} ↗</a>${name==='waiting'?'<button data-preview>Показать ответ</button>':''}</div>${screen(name)}</div>`).join('')
  document.querySelector('form').onchange=e=>location.search=new URLSearchParams(new FormData(e.currentTarget))
}
// Compare the two states in place without replacing the composer.
const preview=document.querySelector('[data-preview]')
if(preview) {
  const main=document.querySelector('[data-screen=waiting]')
  const article=main.querySelector('article')
  const answer=document.querySelector('[data-screen=answer] article')
  article.style.minHeight=Math.max(article.offsetHeight,answer.offsetHeight)+'px'
  preview.onclick=()=>{
    const state=article.dataset.state==='waiting'?'answer':'waiting'
    const next=document.createElement('template')
    next.innerHTML=card(state)
    article.replaceChildren(...next.content.firstElementChild.childNodes)
    article.dataset.state=state
    const section=main.querySelector('section')
    section.toggleAttribute('data-busy',state==='waiting')
    section.lastElementChild.textContent=state==='waiting'?busyNote:idleNote
    sync(section.querySelector('textarea'))
    preview.textContent=state==='answer'?'Показать ожидание':'Показать ответ'
  }
}
function sync(input) {
  input.parentElement.nextElementSibling.hidden=input.value.length<=1000
  input.nextElementSibling.disabled=input.disabled||input.closest('[data-busy]')!==null||!input.value.trim()||input.value.length>1000
}
document.addEventListener('input',e=>{if(e.target.matches('textarea'))sync(e.target)})
document.addEventListener('click',event=>{
  const button=event.target.closest('button')
  if (!button||button.hasAttribute('data-preview')) return
  const main=button.closest('main')
  if (button.matches('[data-example],[data-edit]')) {
    const input=main.querySelector('textarea')
    if(!input) { location.search=href('filled',main.dataset.screen==='saved'?'ru':lang); return }
    input.value=button.hasAttribute('data-edit')?button.closest('article').querySelector('header p').textContent:examples[button.dataset.example]
    sync(input)
    input.focus()
  }
  if (button.matches('[data-rate]')) button.parentElement.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===button)))
  if (button.matches('.star')) {
    const active=button.getAttribute('aria-pressed')!=='true'
    button.setAttribute('aria-pressed',String(active))
    button.setAttribute('aria-label',active?t('Убрать из избранного','Remove from favorites'):t('Добавить в избранное','Add to favorites'))
  }
  if (button.dataset.lang) location.search=href(main.dataset.screen,button.dataset.lang)
  if (button.matches('.send')) {
    const text=main.querySelector('textarea').value.trim()
    const section=main.querySelector('section')
    if(section) {
      section.insertAdjacentHTML('beforebegin',card('searching'))
      section.previousElementSibling.querySelector('header p').textContent=text
      const input=section.querySelector('textarea')
      input.value=''
      sync(input)
      section.scrollIntoView({block:'nearest'})
    } else {
      main.innerHTML=main.querySelector('.safe').outerHTML+main.querySelector('nav').outerHTML+content('searching')
      main.dataset.screen='searching'
      main.querySelector('header p').textContent=text
    }
  }
  if (button.dataset.go) {
    const target=button.dataset.go
    if (target==='saved'&&main.dataset.screen==='favorites') location.search=href(target)+'&from=favorites'
    else if (target==='history'&&main.dataset.screen==='saved'&&query.get('from')==='favorites') location.search=href('favorites')
    else location.search=href(target)
  }
})
