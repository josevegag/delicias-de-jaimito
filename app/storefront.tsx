'use client'
import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ArrowRight, ChevronLeft, ChevronRight, MapPin, Menu as MenuIcon, MessageCircle, Minus, Phone, Plus, Search, ShoppingBag, X, CreditCard, Store, Bike, Utensils, Camera, Globe } from 'lucide-react'
import menu from './menu.json'
import { type Basket, currency, locationName, phone, requestLink, summary, commission } from './orders'

const maps='https://www.google.com/maps/search/?api=1&query=25+Howe+Ave+Passaic+NJ+07055'
const epi='https://order.epipay.com/m4200000526248/en/WebOrder?STORE_CODE=MTAwMA=='
const social='https://www.facebook.com/jaime.ponciano.549'
const categories=[['all','Todo','All'],['antojitos','Antojitos','Street food'],['tortas','Tortas y cemitas','Sandwiches'],['platos','Platos fuertes','Main dishes'],['desayunos','Desayunos','Breakfast'],['bebidas','Bebidas','Drinks'],['postres','Postres','Desserts']]
type Dish = typeof menu[number]
const highlights=[menu[5],menu[6],menu[3],menu[4]]
const cartKey='howe-order-v1'
const normalize=(s:string)=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
function Bloom({className=''}:{className?:string}) {
  return <svg className={className} viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
    {Array.from({length:10},(_,i)=><ellipse key={i} cx="50" cy="25" rx="12" ry="24" transform={'rotate('+36*i+' 50 50)'}/>)}
    <circle cx="50" cy="50" r="18" fill="var(--yolk)"/><circle cx="50" cy="50" r="9" fill="var(--ink)"/>
  </svg>
}
function Picture({g,english}:{g:Dish,english:boolean}){
  const [broken,fail]=useState(false)
  return <span className={'photo '+g.photo}>
    {g.photo && !broken ? <img loading="lazy" alt={english?g.en:g.name} src={'/images/'+g.photo+'.jpg'} onError={()=>fail(true)}/> :
    <span className="soon"><Camera size={23}/>{english?'Coming soon':'Próximamente'}</span>}
  </span>
}
function Qty({n,change,min=1}:{n:number,change:(n:number)=>void,min?:number}){
  return <div className="step"><button disabled={n<=min} onClick={()=>change(n-1)} aria-label="−"><Minus size={16}/></button><b>{n}</b><button disabled={n>=20} onClick={()=>change(n+1)} aria-label="+"><Plus size={16}/></button></div>
}
export default function Storefront({ rewardsEnabled }: { rewardsEnabled: boolean }){
  const [en,setEn]=useState(false)
  const l=(es:string,eng:string)=>en?eng:es
  const [slide,setSlide]=useState(0)
  const hero=highlights[slide]
  const [nav,setNav]=useState(false)
  const [cat,setCat]=useState('all')
  const [search,setSearch]=useState('')
  const [dish,setDish]=useState<Dish|null>(null)
  const [choice,select]=useState(0)
  const [units,setUnits]=useState(1)
  const [cart,setCart]=useState<Basket>({})
  const [orderId,changeId]=useState('')
  const [loaded,setLoaded]=useState(false)
  const [cartOpen,openCart]=useState(false)
  const [delivery,setDelivery]=useState(false)
  const [address,setAddress]=useState('')
  const [note,setNote]=useState('')
  const [active,enable]=useState(false)
  const [sandbox,setSandbox]=useState(false)
  const [sending,setSending]=useState(false)
  const [feedback,notice]=useState('')
  const [receipt,showReceipt]=useState('')
  const dialog=useRef<HTMLDialogElement>(null)
  const {count,lines,subtotal}=summary(cart)
  const close=()=>{setDish(null);openCart(false);notice('')}
  const bag=()=>{setDish(null);openCart(true);notice('');setNav(false)}
  function pick(g:Dish){
    const hit=g.options.findIndex(x=>normalize(x.name).includes(normalize(search.trim())))
    setDish(g);setUnits(1);select(Math.max(hit,0));notice('')
  }
  function adjust(id:string,n:number){
    if(n>20 || (n>0&&!cart[id]&&lines.length>=20)){notice(l('Máximo 20 por opción y 20 opciones diferentes.','Up to 20 per item and 20 different items.'));return false}
    const b={...cart}
    if(n>0)b[id]=n
    else delete b[id]
    setCart(b);changeId(crypto.randomUUID());notice('');return true
  }
  useEffect(()=>{
    let stored=''
    try{
      const old=JSON.parse(localStorage.getItem(cartKey)||'null')
      if(old && Date.now()-old.when<86400000 && summary(old.basket).count && /^[a-f0-9-]{36}$/.test(old.id)){
        stored=old.id;setCart(old.basket);changeId(stored)
      }
    }catch{}
    setLoaded(true)
    const q=new URLSearchParams(location.search)
    const ref=q.get('receipt')
    if(q.has('cancel')){openCart(true);history.replaceState({},'','/')}
    if(ref){
      showReceipt('pending')
      fetch('/api/payment',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({receipt:ref})})
        .then(r=>r.json()).then(v=>{
          if(v.paid && v.id===stored){setCart({});changeId('')}
          showReceipt(v.paid?'paid':'unknown')
          if(v.paid)history.replaceState({},'','/')
        }).catch(()=>showReceipt('unknown'))
    }
    fetch('/api/availability',{cache:'no-store'}).then(r=>r.json()).then(v=>{enable(v.active===true);setSandbox(v.test===true)}).catch(()=>enable(false))
  },[])
  useEffect(()=>{
    if(loaded)try{localStorage.setItem(cartKey,JSON.stringify({id:orderId,basket:cart,when:Date.now()}))}catch{}
  },[cart,orderId,loaded])
  useEffect(()=>{
    const el=dialog.current
    if(!el)return
    if(cartOpen || dish){
      if(!el.open)el.showModal()
      el.scrollTop=0;document.body.style.overflow='hidden'
    }else el.close()
    return ()=>{document.body.style.overflow=''}
  },[cartOpen,dish])
  async function checkout(){
    if(sending)return
    setSending(true);notice('')
    try{
      const res=await fetch('/api/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:orderId,cart,method:'pickup'})})
      const data=await res.json()
      if(!res.ok || new URL(data.url).origin!=='https://checkout.stripe.com')throw Error()
      window.location.assign(data.url)
    }catch{setSending(false);notice(l('No se abrió Stripe. Pide por WhatsApp o llama al restaurante.','Stripe could not open. Please order by WhatsApp or phone.'))}
  }
  const matches=menu.filter(g=>(cat==='all'||cat===g.category)&&normalize([g.name,g.en,...g.options.map(o=>o.name)].join(' ')).includes(normalize(search.trim())))
  const variant=dish?.options[choice]
  const orderReady=!delivery || address.trim().length>=6
  const showPay=active&&!delivery&&!note.trim()&&subtotal>commission&&subtotal<=100000
  return <main lang={en?'en':'es'} id="top">
    <header>
      <div className="wrap top">
        <a className="logo" href="#top" aria-label="Las Delicias de Jaimito"><img src="/images/logo-oficial.png" alt="Las Delicias de Jaimito"/></a>
        <nav className={nav?'isOpen':''} onClick={()=>setNav(false)}>
          <a href="#menu">{l('Menú','Menu')}</a><a href="#galeria">{l('Galería','Gallery')}</a>
          <a href="#visitanos">{l('Visítanos','Visit us')}</a>
          {rewardsEnabled && <a href={en ? '/recompensas?lang=en' : '/recompensas'}>{l('Recompensas','Rewards')}</a>}
          <a className="tel" href={'tel:+'+phone}><Phone size={15}/>201-757-3351</a>
        </nav>
        <div className="right">
          <button className="language" onClick={()=>setEn(!en)} aria-label={l('View in English','Ver en español')}><Globe size={17}/>{l('EN','ES')}</button>
          <button onClick={bag} className="pill dark"><ShoppingBag size={19}/>{l('Mi pedido','My order')}<b>{count}</b></button>
          <button className="mobile" aria-expanded={nav} aria-label={l('Navegación','Navigation')} onClick={()=>setNav(!nav)}>{nav?<X/>:<MenuIcon/>}</button>
        </div>
      </div>
    </header>
    {receipt&&<div className="status" role="status">{receipt==='paid'?l('Pago verificado. Llama al restaurante para confirmar la hora de recogida.','Payment verified. Call for your pickup time.'):receipt==='pending'?l('Verificando pago…','Checking payment…'):l('Pago sin confirmar. Antes de volver a pagar, llama al 201-757-3351.','Payment unconfirmed. Call 201-757-3351 before paying again.')}<button onClick={()=>showReceipt('')} aria-label="OK"><X/></button></div>}
    <section className="hero">
      <div className="wrap lead">
        <div className="intro">
          <a className="eyebrow" href="#visitanos"><MapPin size={16}/> Passaic, New Jersey</a>
          <h1>Las Delicias<br/><em>de Jaimito</em></h1>
          <p>{l('Tacos, tortas y antojitos mexicanos. Elige tus favoritos y pídelos directamente a nuestra cocina.','Tacos, tortas and Mexican favorites. Pick your dishes and order directly from our kitchen.')}</p>
          <div className="actions">
            <a className="pill red" href="#menu">{l('Ver el menú','View menu')} <ArrowRight size={20}/></a>
            <a className="under" href={'https://wa.me/'+phone} target="_blank" rel="noreferrer"><MessageCircle size={19}/>WhatsApp</a>
          </div>
        </div>
        <div className="showcase">
          <div className="plate">
            <button className="feature" onClick={()=>pick(hero)} aria-label={l('Pedir ','Order ')+hero.name}><Picture key={hero.id} g={hero} english={en}/></button>
            <Bloom className="floral"/><Bloom className="floral little"/>
            <svg viewBox="0 0 90 80" className="rays" fill="none" aria-hidden="true"><path d="M12 14L41 42M52 6L59 34M6 62L33 59" stroke="currentColor" strokeWidth="9" strokeLinecap="round"/></svg>
            <div className="slideCtl">
              <button aria-label={l('Anterior','Previous')} onClick={()=>setSlide((slide+3)%4)}><ChevronLeft/></button>
              <button aria-live="polite" onClick={()=>pick(hero)}>{en?hero.en:hero.name}</button>
              <button aria-label={l('Siguiente','Next')} onClick={()=>setSlide((slide+1)%4)}><ChevronRight/></button>
            </div>
          </div>
        </div>
      </div>
      <div className="trim" aria-hidden="true"/>
    </section>
    <section id="menu" className="wrap catalog">
      <div className="heading">
        <div><span className="eyebrow"><Utensils size={16}/>{l('Para recoger o a domicilio','Pickup or delivery')}</span>
          <h2>{l('Nuestro menú','Our menu')}</h2></div>
        <label className="search"><Search size={19}/><input type="search" placeholder={l('Buscar un platillo','Find a dish')} aria-label={l('Buscar','Search')} value={search} onChange={e=>{setSearch(e.target.value);setCat('all')}}/></label>
      </div>
      <div className="filters">{categories.map(([key,es,eng])=><button key={key} aria-pressed={cat===key} onClick={e=>{setCat(key);setSearch('');e.currentTarget.scrollIntoView({block:'nearest',inline:'nearest'})}}>{en?eng:es}</button>)}</div>
      <div className="cards">
        {matches.map(g=><button key={g.id} className={'food '+(g.photo?'':'compact')} onClick={()=>pick(g)}>
          <Picture g={g} english={en}/>
          <span className="cardBody"><strong>{en?g.en:g.name}</strong>
            <span className="desc">{(en?g.eng:g.desc)||g.options.length+l(' opciones',' options')}</span>
            <span className="price">{g.options.length>1&&<small>{l('Desde','From')}</small>}{currency(Math.min(...g.options.map(x=>x.price)))}<span className="add"><Plus size={21}/></span></span>
          </span>
        </button>)}
      </div>
      {!matches.length&&<div className="empty"><Search/><p>{l('No encontramos ese platillo.','No dishes found.')}</p><button className="under" onClick={()=>{setSearch('');setCat('all')}}>{l('Ver todo','See all')}</button></div>}
      <p className="fine">{l('Precios en USD antes de impuestos. Confirma disponibilidad, entrega y precios especiales con el restaurante.','USD before tax. Confirm availability, delivery and special prices with the restaurant.')}</p>
    </section>
    <section id="galeria" className="strip"><div className="wrap"><div className="heading"><h2>{l('De nuestra cocina','From our kitchen')}</h2><a className="under" href={social}>Facebook <ArrowUpRight size={18}/></a></div>
      <div className="gallery">{menu.filter(g=>g.photo).map(g=><button key={g.id} onClick={()=>pick(g)} aria-label={g.name}><Picture g={g} english={en}/></button>)}</div></div></section>
    <section id="visitanos" className="wrap visit">
      <img loading="lazy" src="/images/restaurante.jpg" alt="Las Delicias de Jaimito · 25 Howe Ave"/>
      <div><span className="eyebrow"><Bloom/>{l('En el corazón de Passaic','In the heart of Passaic')}</span>
      <h2>{l('Ven a vernos','Come visit')}</h2>
      <a href={maps} className="detail"><MapPin/> {locationName}</a>
      <a className="detail" href={'tel:+'+phone}><Phone/> (201) 757-3351</a>
      <p>{l('Llámanos para consultar el horario de hoy.','Call for today’s hours.')}</p>
      <a href={maps} className="pill dark">{l('Cómo llegar','Get directions')}<ArrowUpRight size={18}/></a></div>
    </section>
    <footer><div className="wrap"><strong>© Las Delicias de Jaimito LLC</strong><a href={epi} target="_blank" rel="noreferrer">{l('Pedir en EpiPay','Order on EpiPay')} ↗</a><span>TechMonke Robotics LLC</span></div></footer>
    {count>0&&!cartOpen&&!dish&&<button className="float pill dark" onClick={bag}><ShoppingBag size={20}/>{l('Ver pedido','My order')} ({count}) <span>{currency(subtotal)}</span></button>}
    <dialog ref={dialog} onCancel={close} aria-label={dish?.name||l('Mi pedido','My order')} onClick={e=>{if(e.target===e.currentTarget)close()}}>
      <div className="popup">
        <button className="exit" aria-label={l('Cerrar','Close')} onClick={close}><X size={21}/></button>
        {dish&&variant&&<>
          {dish.photo&&<Picture key={dish.id} g={dish} english={en}/>}
          <div className="inside">
            <h3>{en?dish.en:dish.name}</h3>
            <p>{(en?dish.eng:dish.desc)||l('Elige una opción','Choose one')}</p>
            <div className="choices">
            {dish.options.map((o,i)=><label className={choice===i?'selected':''} key={o.id}><input type="radio" name="item" checked={choice===i} onChange={()=>select(i)}/>{o.name}<b>{currency(o.price)}</b></label>)}
            </div>
          </div>
          <div className="windowBar">{feedback&&<p role="alert">{feedback}</p>}<div className="controls"><Qty n={units} change={setUnits}/><button className="pill red" onClick={()=>{if(adjust(variant.id,units+(cart[variant.id]||0)))bag()}}>{l('Agregar','Add')} · {currency(units*variant.price)}</button></div></div>
        </>}
        {cartOpen&&<div className="inside cart">
          <h3>{l('Mi pedido','My order')}</h3>
          {!count?<div className="empty"><ShoppingBag size={38}/><p>{l('Todavía no tienes platillos.','Your bag is empty.')}</p><a className="pill red" href="#menu" onClick={close}>{l('Ver menú','View menu')}</a></div>:<>
          <div className="switch">{[false,true].map(v=><button key={String(v)} aria-pressed={delivery===v} onClick={()=>setDelivery(v)}>{v?<Bike size={18}/>:<Store size={18}/>}{v?l('A domicilio','Delivery'):l('Recoger','Pickup')}</button>)}</div>
          {delivery?<label className="field">{l('Dirección y ciudad','Delivery address & city')}<input value={address} maxLength={150} autoComplete="street-address" onChange={e=>setAddress(e.target.value)} placeholder={l('Calle, número, ciudad y código postal','Street, city and ZIP code')}/></label>:<p className="where"><MapPin size={16}/>{locationName}</p>}
          {lines.map(i=><div key={i.id} className="row"><div><strong>{en?i.english:i.group}</strong><div>{i.name}</div></div><b>{currency(i.qty*i.price)}</b><Qty min={0} n={i.qty} change={n=>adjust(i.id,n)}/></div>)}
          <a className="more" href="#menu" onClick={close}><Plus size={15}/>{l('Agregar más','Add more')}</a>
          <label className="field">{l('Notas para la cocina','Kitchen notes')}<input value={note} maxLength={150} onChange={e=>setNote(e.target.value)} placeholder={l('Opcional','Optional')}/></label>
          <div className="subtotal"><b>Subtotal</b><b>{currency(subtotal)}</b></div>
          <div className="subtext">{l('El restaurante confirma el total con impuestos y cualquier costo de entrega. Envía el mensaje en WhatsApp para solicitar tu pedido.','The restaurant confirms tax and any delivery fee. Send your message on WhatsApp to request the order.')}</div>
          {showPay&&<button className="pill dark wide" disabled={sending} onClick={checkout}><CreditCard size={19}/>{sandbox?'TEST · ':''}{sending?'…':l('Pagar con Stripe','Pay with Stripe')}</button>}
          {feedback&&<p role="alert">{feedback}</p>}
          <a className="pill green wide" aria-disabled={!orderReady||sending} target="_blank" rel="noreferrer" href={orderReady&&!sending?requestLink(cart,delivery,address,note):undefined}><MessageCircle size={20}/>{l('Pedir por WhatsApp','Order via WhatsApp')}</a>
          <div className="call">{l('¿Prefieres llamar?','Prefer to call?')} <a href={'tel:+'+phone}>201-757-3351</a></div>
          </>}
        </div>}
      </div>
    </dialog>
  </main>
}
