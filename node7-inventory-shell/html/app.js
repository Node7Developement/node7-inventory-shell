(() => {
'use strict';

const $ = (id) => document.getElementById(id);
const app = $('app');
const shell = $('shell');
const closeButton = $('closeButton');
const radial = $('radial');
const searchInput = $('searchInput');
const primaryGrid = $('primaryGrid');
const secondaryGrid = $('secondaryGrid');
const secondaryPane = $('secondaryPane');
const emptyDetails = $('emptyDetails');
const itemDetails = $('itemDetails');
const tradePanel = $('tradePanel');
const hotbar = $('hotbar');
const hotbarOnly = $('hotbarOnly');
const itemBox = $('itemBox');

document.documentElement.style.background = 'transparent';
document.body.style.background = 'transparent';
app.classList.add('is-hidden');
app.setAttribute('aria-hidden','true');

const state = {
    open:false, payload:{}, mode:'player', primary:{}, secondary:{}, selected:null,
    selectedSource:'player', category:'all', search:'', quantity:1, tradeData:null,
    hotbarItems:{}, itemBoxTimer:null, drag:null, quantityExplicit:false, busy:false,
    suppressClick:false
};

const categories = [
    ['all','All','◆'],['weapons','Weapons','♠'],['ammunition','Ammo','◈'],
    ['consumables','Provisions','●'],['medical','Medical','✚'],['tools','Tools','⌁'],
    ['materials','Materials','▧'],['valuables','Valuables','◇']
];

const ownResource = () => typeof GetParentResourceName === 'function' ? GetParentResourceName() : 'node7-inventory-shell';

const successfulImageSources = new Map();

async function postOwn(endpoint,payload={}) {
    try {
        const response = await fetch(`https://${ownResource()}/${endpoint}`, {
            method:'POST', headers:{'Content-Type':'application/json; charset=UTF-8'},
            body:JSON.stringify(payload)
        });
        return await response.json();
    } catch (_) { return {ok:false}; }
}

async function postInventory(endpoint,payload={}) {
    payload.token = payload.token || state.payload.invToken;
    const result = await postOwn('inventoryAction', {
        action: endpoint,
        payload
    });

    if (result === false || result?.ok === false) {
        console.error(`[NODE7 inventory shell] ${endpoint} was rejected`);
    }

    return result;
}

function escapeText(value) { return String(value ?? ''); }
function number(value,fallback=0) { const n=Number(value); return Number.isFinite(n)?n:fallback; }
function clamp(value,min,max) { return Math.max(min,Math.min(max,value)); }

function parseMaybeJson(value) {
    if (typeof value !== 'string') return value;
    const text = value.trim();
    if (!text || (!text.startsWith('{') && !text.startsWith('['))) return value;
    try { return JSON.parse(text); } catch (_) { return value; }
}

function looksLikeItem(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value)
        && (value.name !== undefined || value.label !== undefined || value.slot !== undefined
            || value.amount !== undefined || value.image !== undefined);
}

function unwrapInventory(input) {
    let value = parseMaybeJson(input);

    for (let depth = 0; depth < 5; depth++) {
        if (!value || typeof value !== 'object') return value;
        if (Array.isArray(value)) return value;
        if (looksLikeItem(value)) return [value];

        const values = Object.values(value);
        if (values.some((entry) => looksLikeItem(parseMaybeJson(entry)))) return value;

        const nested = value.inventory ?? value.items ?? value.playerInventory
            ?? value.slots ?? value.data ?? value.result;
        if (nested === undefined || nested === value) return value;
        value = parseMaybeJson(nested);
    }

    return value;
}

function normalizeItems(input) {
    const output = {};
    const source = unwrapInventory(input);
    if (!source || typeof source !== 'object') return output;

    const entries = Array.isArray(source)
        ? source.map((item,index) => [index + 1,item])
        : Object.entries(source);

    let fallbackSlot = 1;
    entries.forEach(([key,rawItem]) => {
        let item = parseMaybeJson(rawItem);
        if (item && typeof item === 'object' && !Array.isArray(item)
            && !looksLikeItem(item) && looksLikeItem(item.item)) {
            item = {...item.item, ...item};
            delete item.item;
        }
        if (!looksLikeItem(item)) return;

        const keyedSlot = Number(key);
        const rawSlot = item.slot ?? item.Slot ?? (Number.isFinite(keyedSlot) ? keyedSlot : fallbackSlot);
        let slot = Math.floor(number(rawSlot,fallbackSlot));
        if (slot < 1) slot = fallbackSlot;
        while (output[slot]) slot += 1;

        output[slot] = {...item,slot};
        fallbackSlot = Math.max(fallbackSlot,slot + 1);
    });

    return output;
}

function categorize(item) {
    if (!item) return 'all';
    const explicit = String(item.category || item.type || item.info?.category || '').toLowerCase().replace(/[\s-]+/g,'_');
    const text = `${item.name||''} ${item.label||''} ${item.type||''} ${explicit}`.toLowerCase();
    if (explicit.includes('weapon') || text.includes('weapon_')) return 'weapons';
    if (/ammo|ammunition|bullet|cartridge|shell|arrow|bolt/.test(text)) return 'ammunition';
    if (/medical|medicine|bandage|tonic|health|remedy/.test(text)) return 'medical';
    if (/food|water|drink|coffee|meat|bread|stew|fruit|consum/.test(text)) return 'consumables';
    if (/tool|hammer|axe|pickaxe|knife|lantern|lasso|fishing/.test(text)) return 'tools';
    if (/material|wood|stone|ore|iron|coal|leather|hide|pelt|cloth|herb|plant|craft/.test(text)) return 'materials';
    if (/gold|gem|jewel|watch|ring|valuable|coin|diamond/.test(text)) return 'valuables';
    return explicit || 'all';
}

function itemImageKey(item) {
    return String(item?.image || item?.imageUrl || item?.icon || '').trim();
}

function itemImageCandidates(item) {
    const raw = itemImageKey(item);
    if (!raw) return [];
    if (/^(https?:|nui:|data:)/i.test(raw)) return [raw];

    const filename = raw.replace(/^html\/images\//i,'').replace(/^images\//i,'').replace(/^\/+/,'');
    const encoded = filename.split('/').map(encodeURIComponent).join('/');
    const configured = String(state.payload.imageBase || '').trim();
    const remembered = successfulImageSources.get(raw) || '';
    const candidates = [
        remembered,
        configured ? configured.replace(/\/?$/,'/') + encoded : '',
        `https://cfx-nui-node7-inventory/html/images/${encoded}`,
        `nui://node7-inventory/html/images/${encoded}`
    ].filter(Boolean);

    return [...new Set(candidates)];
}

function attachItemImage(container,item,className='') {
    const candidates = itemImageCandidates(item);
    if (!candidates.length) return false;

    const imageKey = itemImageKey(item);
    const img = document.createElement('img');
    let imageIndex = 0;
    let finished = false;

    if (className) img.className = className;
    img.alt = '';
    img.draggable = false;
    img.decoding = 'async';

    const tryCandidate = () => {
        if (finished || imageIndex >= candidates.length) return;
        img.src = candidates[imageIndex];
    };

    img.onload = () => {
        finished = true;
        if (imageKey) successfulImageSources.set(imageKey,candidates[imageIndex]);
    };

    img.onerror = () => {
        if (finished) return;
        imageIndex += 1;
        if (imageIndex < candidates.length) {
            tryCandidate();
            return;
        }
        finished = true;
        img.remove();
        if (!container.querySelector('.fallback-icon')) {
            const fallback = document.createElement('span');
            fallback.className = 'fallback-icon';
            fallback.textContent = '◇';
            container.appendChild(fallback);
        }
    };

    container.appendChild(img);
    tryCandidate();
    return true;
}

function itemImage(item) {
    return itemImageCandidates(item)[0] || '';
}

function currentWeight(items) {
    return Object.values(items).reduce((sum,item) => sum + (number(item.weight)*Math.max(1,number(item.amount,1))),0);
}
function kg(value) { return `${(number(value)/1000).toFixed(1)} kg`; }
function money(item) {
    const value = item?.price ?? item?.value ?? item?.info?.price;
    if (value === undefined || value === null) return '—';
    return `$${number(value).toFixed(2)}`;
}
function condition(item) {
    const v = item?.info?.quality ?? item?.quality ?? item?.durability;
    return v === undefined || v === null ? '—' : `${Math.round(number(v))}%`;
}

function modeFromPayload(payload) {
    if (payload.mode) return payload.mode;
    const name = String(payload.other?.name || '').toLowerCase();
    if (name.startsWith('drop-')) return 'ground';
    if (name.startsWith('otherplayer-')) return 'other';
    if (payload.tradeId) return 'trade';
    if (payload.other) return 'stash';
    return 'player';
}

function modeLabels() {
    const map = {
        player:['PLAYER INVENTORY','Satchel contents'],
        stash:['STASH TRANSFER','Persistent storage'],
        ground:['GROUND ITEMS','World drop'],
        other:['OTHER PLAYER','Inspected inventory'],
        shop:['SHOP INVENTORY','Stock and purchase'],
        trade:['PLAYER TRADE','Secure exchange']
    };
    return map[state.mode] || map.player;
}

function setModeClasses() {
    shell.className = `shell mode-${state.mode}`;
    const labels = modeLabels();
    $('modeLabel').textContent = labels[0];
    $('playerLabel').textContent = labels[1];
    $('primaryTitle').textContent = state.mode === 'shop' ? 'Player Inventory' : 'Player Inventory';
    $('primarySubtitle').textContent = state.payload.playerName || 'Satchel';
    const hasSecondary = ['stash','ground','other','shop'].includes(state.mode);
    secondaryPane.classList.toggle('is-hidden',!hasSecondary);
    if (hasSecondary) {
        const secondaryLabels = {
            stash:['Stash Inventory',state.payload.other?.label || 'Storage'],
            ground:['Ground Items',state.payload.other?.label || 'Drop'],
            other:['Nearby Player',state.payload.other?.label || 'Other inventory'],
            shop:['Shop Stock',state.payload.other?.label || 'Catalogue']
        }[state.mode];
        $('secondaryTitle').textContent = secondaryLabels[0];
        $('secondarySubtitle').textContent = secondaryLabels[1];
    }
    tradePanel.classList.toggle('is-hidden',state.mode !== 'trade');
    itemDetails.classList.toggle('is-hidden',!state.selected || state.mode === 'trade');
    emptyDetails.classList.toggle('is-hidden',!!state.selected || state.mode === 'trade');
    $('profileName').textContent = state.payload.playerName || 'Player';
    const info = state.payload.playerInfo || {};
    $('profileInfo').textContent = [info.job,info.gang].filter(Boolean).join(' · ') || 'Inventory owner';
}

function renderRadial() {
    radial.replaceChildren();
    const cx=125,cy=125,r=101;
    categories.forEach(([id,label,symbol],index) => {
        const angle=(index/categories.length)*Math.PI*2-Math.PI/2;
        const button=document.createElement('button');
        button.type='button';
        button.className=`radial-button${state.category===id?' active':''}`;
        button.style.left=`${cx+Math.cos(angle)*r}px`;
        button.style.top=`${cy+Math.sin(angle)*r}px`;
        const count=Object.values(state.primary).filter(item => id==='all'||categorize(item)===id).length;
        button.innerHTML=`<b>${symbol}</b><span>${label}</span><small>${count}</small>`;
        button.addEventListener('click',()=>{state.category=id;renderAll();});
        radial.appendChild(button);
    });
}

function filtered(item) {
    if (!item) return false;
    if (state.category!=='all' && categorize(item)!==state.category) return false;
    const q=state.search.trim().toLowerCase();
    if (!q) return true;
    return `${item.name||''} ${item.label||''} ${item.description||''} ${item.info?.description||''}`.toLowerCase().includes(q);
}

function cloneItem(item) {
    if (!item || typeof item !== 'object') return item;
    let info = item.info;
    if (info && typeof info === 'object') {
        try { info = JSON.parse(JSON.stringify(info)); } catch (_) { info = {...info}; }
    }
    return {...item, info};
}

function removeDragGhost() {
    document.querySelectorAll('.inventory-drag-ghost').forEach((element) => element.remove());
    document.body.classList.remove('inventory-dragging');
    document.querySelectorAll('.slot.drag-over').forEach((element) => element.classList.remove('drag-over'));
}

function createDragGhost(drag) {
    removeDragGhost();
    const ghost = document.createElement('div');
    ghost.className = 'inventory-drag-ghost';

    attachItemImage(ghost,drag.item);

    const label = document.createElement('span');
    label.textContent = drag.item.label || drag.item.name || 'Item';
    ghost.appendChild(label);

    const amount = document.createElement('b');
    amount.textContent = `×${drag.amount}`;
    ghost.appendChild(amount);

    document.body.appendChild(ghost);
    document.body.classList.add('inventory-dragging');
    return ghost;
}

function positionDragGhost(event) {
    if (!state.drag?.ghost) return;
    state.drag.ghost.style.left = `${event.clientX + 14}px`;
    state.drag.ghost.style.top = `${event.clientY + 14}px`;
}

function beginPointerDrag(pane,item,event) {
    if (state.busy || !item || event.button !== 0) return;

    const originalAmount = Math.max(1,Math.floor(number(item.amount,1)));
    const requestedAmount = state.quantityExplicit
        && state.selected?.slot === item.slot
        && state.selectedSource === pane
        ? quantity()
        : originalAmount;

    state.drag = {
        pane,
        item: cloneItem(item),
        sourceSlot: Math.max(1,Math.floor(number(item.slot,0))),
        originalAmount,
        amount: Math.min(Math.max(1,requestedAmount),originalAmount),
        startX: event.clientX,
        startY: event.clientY,
        active: false,
        ghost: null
    };
}

function updatePointerDrag(event) {
    const drag = state.drag;
    if (!drag || state.busy) return;

    if (!drag.active) {
        const dx = Math.abs(event.clientX - drag.startX);
        const dy = Math.abs(event.clientY - drag.startY);
        if (dx < 5 && dy < 5) return;
        drag.active = true;
        drag.ghost = createDragGhost(drag);
    }

    positionDragGhost(event);

    const target = document.elementFromPoint(event.clientX,event.clientY)?.closest('.slot');
    document.querySelectorAll('.slot.drag-over').forEach((element) => element.classList.remove('drag-over'));
    if (target && app.contains(target)) target.classList.add('drag-over');
}

async function finishPointerDrag(event) {
    const drag = state.drag;
    if (!drag) return;

    if (!drag.active) {
        state.drag = null;
        removeDragGhost();
        return;
    }

    // Match the original node7-inventory interaction: an item only moves when
    // released over a real inventory slot. Releasing elsewhere cancels the drag;
    // physical ground drops remain on the dedicated Drop action.
    const pointTarget = document.elementFromPoint(event.clientX,event.clientY);
    const target = pointTarget && typeof pointTarget.closest === 'function'
        ? pointTarget.closest('.slot')
        : null;

    removeDragGhost();
    state.suppressClick = true;
    setTimeout(() => { state.suppressClick = false; }, 0);

    if (target && app.contains(target)) {
        const targetPane = target.dataset.pane;
        const targetSlot = Number(target.dataset.slot);
        const sameSlot = targetPane === drag.pane && targetSlot === Number(drag.sourceSlot);
        if (!sameSlot) await handleDrop(targetPane,targetSlot);
    }

    state.drag = null;
}

function createSlot(pane,slotIndex,item) {
    const button=document.createElement('button');
    button.type='button';
    button.className=`slot${item?'':' empty-slot'}${state.selected?.slot===slotIndex&&state.selectedSource===pane?' selected':''}`;
    button.dataset.pane=pane;
    button.dataset.slot=String(slotIndex);
    button.innerHTML=`<small class="slot-index">${slotIndex}</small>`;

    if (!item) return button;

    if (!attachItemImage(button,item)) {
        const fallback=document.createElement('span');
        fallback.className='fallback-icon';
        fallback.textContent='◇';
        button.appendChild(fallback);
    }

    const label=document.createElement('span');
    label.className='slot-label';
    label.textContent=item.label||item.name||'Item';
    button.appendChild(label);

    const amount=document.createElement('span');
    amount.className='slot-amount';
    amount.textContent=`×${Math.max(1,number(item.amount,1))}`;
    button.appendChild(amount);

    if (state.mode==='shop' && pane==='other') {
        const price=document.createElement('span');
        price.className='slot-price';
        price.textContent=money(item);
        button.appendChild(price);
    }

    button.addEventListener('click',()=>{
        if (state.suppressClick) return;
        selectItem(pane,item);
    });
    button.addEventListener('dblclick',()=>{
        if (state.suppressClick) return;
        selectItem(pane,item);
        if(pane==='player') useSelected();
    });
    button.addEventListener('mousedown',(event)=>{
        if (event.button === 0) {
            event.preventDefault();

            // Do not call selectItem() here: it rebuilds the slot grid while the
            // mouse button is held and RedM CEF loses the original drag target.
            state.selected=cloneItem(item);
            state.selectedSource=pane;
            if (state.quantityExplicit) {
                state.quantity=clamp(state.quantity,1,Math.max(1,number(item.amount,1)));
            } else {
                state.quantity=1;
            }
            renderDetails();
            beginPointerDrag(pane,item,event);
        } else if (event.button === 2) {
            event.preventDefault();
            state.selected=cloneItem(item);
            state.selectedSource=pane;
            if (state.quantityExplicit) {
                state.quantity=clamp(state.quantity,1,Math.max(1,number(item.amount,1)));
            } else {
                state.quantity=1;
            }
            renderDetails();
            quickTransfer(pane,item);
        }
    });
    button.addEventListener('contextmenu',(event)=>event.preventDefault());
    return button;
}

function slotRenderKey(pane,slot,item) {
    if (!item) return `${pane}:${slot}:empty`;
    const info = item.info && typeof item.info === 'object' ? item.info : {};
    return [
        pane,slot,item.name||'',item.label||'',itemImageKey(item),
        number(item.amount,1),number(item.weight,0),item.unique===true?'1':'0',
        info.quality??'',info.durability??'',info.serial??'',
        state.mode==='shop'&&pane==='other' ? (item.price??item.value??info.price??'') : ''
    ].join('|');
}

function renderGrid(target,pane,items,slots) {
    const max=Math.max(1,Math.floor(number(slots,30)));

    for(let slot=1;slot<=max;slot++) {
        const rawItem=items[slot];
        const item=rawItem&&filtered(rawItem)?rawItem:null;
        const key=slotRenderKey(pane,slot,item);
        const existing=target.children[slot-1];

        if (!existing) {
            const created=createSlot(pane,slot,item);
            created.dataset.renderKey=key;
            target.appendChild(created);
        } else if (existing.dataset.renderKey!==key) {
            const created=createSlot(pane,slot,item);
            created.dataset.renderKey=key;
            existing.replaceWith(created);
        } else {
            existing.classList.toggle('selected',state.selected?.slot===slot&&state.selectedSource===pane);
        }
    }

    while(target.children.length>max) target.lastElementChild.remove();

    const count=Object.values(items).filter(Boolean).length;
    $(pane==='player'?'primaryCount':'secondaryCount').textContent=`${count} / ${max}`;
}

function selectItem(source,item) {
    state.selected=cloneItem(item);
    state.selectedSource=source;
    if (state.quantityExplicit) {
        state.quantity=clamp(state.quantity,1,Math.max(1,number(item.amount,1)));
    } else {
        state.quantity=1;
    }
    renderDetails();
    renderGrids();
}

function renderDetails() {
    const item=state.selected;
    const show=!!item && state.mode!=='trade';
    itemDetails.classList.toggle('is-hidden',!show);
    emptyDetails.classList.toggle('is-hidden',show||state.mode==='trade');
    if (!show) return;
    $('selectedSource').textContent=state.selectedSource==='player'?'Player inventory':'Secondary inventory';
    $('detailCategory').textContent=categorize(item).toUpperCase();
    $('detailName').textContent=item.label||item.name||'Item';
    $('detailDescription').textContent=item.info?.description||item.description||'No description available.';
    $('detailAmount').textContent=Math.max(1,number(item.amount,1));
    $('detailWeight').textContent=kg(number(item.weight)*Math.max(1,number(item.amount,1)));
    $('detailCondition').textContent=condition(item);
    $('detailValue').textContent=money(item);
    const src=itemImage(item); const image=$('detailImage'); const fallback=$('detailFallback');
    if(src){image.src=src;image.classList.remove('is-hidden');fallback.classList.add('is-hidden');image.onerror=()=>{image.classList.add('is-hidden');fallback.classList.remove('is-hidden');};}
    else{image.removeAttribute('src');image.classList.add('is-hidden');fallback.classList.remove('is-hidden');}
    $('quantityInput').max=String(Math.max(1,number(item.amount,1)));$('quantityInput').value=String(state.quantity);
    const metadata=$('metadataList');metadata.replaceChildren();
    const info=item.info&&typeof item.info==='object'?item.info:{};
    Object.entries(info).filter(([key])=>!['description','components','componentshash'].includes(key)).slice(0,14).forEach(([key,value])=>{
        const row=document.createElement('div');row.className='metadata-row';
        const k=document.createElement('span');k.textContent=key.replace(/_/g,' ');
        const v=document.createElement('b');v.textContent=typeof value==='object'?JSON.stringify(value):String(value);
        row.append(k,v);metadata.appendChild(row);
    });
    const action=(id)=>document.querySelector(`[data-action="${id}"]`);
    action('use').classList.toggle('is-hidden',state.selectedSource!=='player'||item.useable===false||state.mode==='shop');
    action('give').classList.toggle('is-hidden',state.selectedSource!=='player'||state.mode==='shop');
    action('drop').classList.toggle('is-hidden',state.selectedSource!=='player'||state.mode==='shop');
    action('transfer').classList.toggle('is-hidden',!['stash','ground','other'].includes(state.mode));
    action('trade').classList.toggle('is-hidden',state.mode!=='trade'||state.selectedSource!=='player');
    action('purchase').classList.toggle('is-hidden',state.mode!=='shop'||state.selectedSource!=='other');
}

function renderGrids() {
    const playerSlots=state.payload.slots||30;
    const otherSlots=state.payload.other?.slots||Math.max(24,Object.keys(state.secondary).length);
    renderGrid(primaryGrid,'player',state.primary,playerSlots);
    if(['stash','ground','other','shop'].includes(state.mode)) renderGrid(secondaryGrid,'other',state.secondary,otherSlots);
}

function renderWeight() {
    const current=currentWeight(state.primary);
    const max=number(state.payload.maxweight);
    $('weightText').textContent=`${(current/1000).toFixed(1)} / ${(max/1000).toFixed(1)} KG`;
    $('weightFill').style.width=`${max>0?clamp(current/max*100,0,100):0}%`;
    $('categoryCount').textContent=`${Object.values(state.primary).filter(Boolean).length} items`;
}

function renderHotbar(target=hotbar,items=state.hotbarItems) {
    target.replaceChildren();
    for(let i=1;i<=5;i++){
        const item=items[i]||state.primary[i];
        const slot=document.createElement('div');slot.className='hotbar-slot';slot.dataset.slot=String(i);
        const num=document.createElement('small');num.textContent=String(i);slot.appendChild(num);
        if(item){
            attachItemImage(slot,item);
            const amount=document.createElement('span');amount.textContent=`×${Math.max(1,number(item.amount,1))}`;slot.appendChild(amount);
        }
        target.appendChild(slot);
    }
}

function ownTradeItems() {
    const t=state.tradeData||{};
    const myId=number(state.payload.playerId);
    return myId===number(t.initiator)?(t.initiatorItems||{}):(t.targetItems||{});
}
function theirTradeItems() {
    const t=state.tradeData||{};
    const myId=number(state.payload.playerId);
    return myId===number(t.initiator)?(t.targetItems||{}):(t.initiatorItems||{});
}
function accepted(side) {
    const t=state.tradeData||{};const myId=number(state.payload.playerId);
    const mine=myId===number(t.initiator)?t.initiatorAccepted:t.targetAccepted;
    const theirs=myId===number(t.initiator)?t.targetAccepted:t.initiatorAccepted;
    return side==='mine'?!!mine:!!theirs;
}
function renderOffer(target,items,removable) {
    target.replaceChildren();const values=Object.values(items||{});
    for(let i=0;i<4;i++){
        const item=values[i];const slot=document.createElement('button');slot.type='button';slot.className='offer-slot';
        if(item){const src=itemImage(item);if(src){const img=document.createElement('img');img.src=src;img.alt='';slot.appendChild(img);}const a=document.createElement('span');a.textContent=`×${item.amount||1}`;slot.appendChild(a);if(removable)slot.addEventListener('click',()=>postInventory('RemoveTradeItem',{tradeId:state.payload.tradeId,tradeSlot:item.slot,token:state.payload.invToken}));}
        else slot.textContent='+';
        target.appendChild(slot);
    }
}
function renderTrade() {
    if(state.mode!=='trade')return;
    $('partnerName').textContent=state.payload.partnerName||'Their Offer';
    $('myTradeState').textContent=accepted('mine')?'Accepted':'Not accepted';
    $('theirTradeState').textContent=accepted('theirs')?'Accepted':'Not accepted';
    renderOffer($('myOffer'),ownTradeItems(),true);
    renderOffer($('theirOffer'),theirTradeItems(),false);
}

function renderAll() {
    setModeClasses();renderRadial();renderGrids();renderDetails();renderWeight();renderHotbar();renderTrade();
}

function quantity() {
    const max=Math.max(1,number(state.selected?.amount,1));
    return clamp(Math.floor(number($('quantityInput').value,state.quantity)),1,max);
}
function setQuantity(value){
    state.quantity=clamp(Math.floor(number(value,1)),1,Math.max(1,number(state.selected?.amount,1)));
    state.quantityExplicit=true;
    $('quantityInput').value=String(state.quantity);
}

function slotLimitForPane(pane) {
    if (pane === 'player') return Math.max(1,Math.floor(number(state.payload.slots,30)));
    return Math.max(1,Math.floor(number(state.payload.other?.slots,30)));
}

function findTransferTarget(targetPane,item) {
    const targetMap = targetPane === 'player' ? state.primary : state.secondary;
    const stackSlot = Object.keys(targetMap).find((slot) => {
        const targetItem = targetMap[slot];
        return targetItem
            && targetItem.name === item.name
            && !targetItem.unique
            && !item.unique
            && metadataEqual(targetItem.info,item.info);
    });
    if (stackSlot) return Number(stackSlot);

    const limit = slotLimitForPane(targetPane);
    for (let slot=1;slot<=limit;slot++) {
        if (!targetMap[slot]) return slot;
    }
    return null;
}

async function quickTransfer(sourcePane,item=state.selected) {
    if (state.busy || !item || !['stash','ground','other'].includes(state.mode)) return;
    const targetPane = sourcePane === 'player' ? 'other' : 'player';
    const targetSlot = findTransferTarget(targetPane,item);
    if (!targetSlot) {
        await postInventory('PlayDropFail',{token:state.payload.invToken});
        return;
    }

    const originalAmount = Math.max(1,Math.floor(number(item.amount,1)));
    const moved = state.quantityExplicit
        && state.selected?.slot === item.slot
        && state.selectedSource === sourcePane
        ? Math.min(quantity(),originalAmount)
        : 1;

    state.drag = {
        pane:sourcePane,
        item:cloneItem(item),
        sourceSlot:item.slot,
        originalAmount,
        amount:moved,
        active:true,
        ghost:null
    };
    await handleDrop(targetPane,targetSlot);
    state.drag=null;
}

async function transferSelected() {
    if (!state.selected) return;
    await quickTransfer(state.selectedSource,state.selected);
}

async function dropDraggedItem(drag) {
    if (!drag || drag.pane !== 'player' || state.busy) return;
    const source = cloneItem(drag.item);
    const amount = Math.min(Math.max(1,Math.floor(number(drag.amount,1))),Math.max(1,Math.floor(number(drag.originalAmount,1))));
    const fromSlot = Math.max(1,Math.floor(number(drag.sourceSlot,0)));
    if (!source?.name || fromSlot < 1) return;

    state.busy=true;
    try {
        const dropName=await postInventory('DropItem',{
            ...source,
            info:source.info&&typeof source.info==='object'?source.info:{},
            amount,
            slot:1,
            inventory:'other',
            fromSlot,
            token:state.payload.invToken
        });
        if (!dropName) {
            await postInventory('PlayDropFail',{token:state.payload.invToken});
            return;
        }

        const live=state.primary[fromSlot];
        if(live){
            const remaining=Math.max(0,Math.floor(number(live.amount,1))-amount);
            if(remaining>0) live.amount=remaining;
            else delete state.primary[fromSlot];
        }

        const dropped={...source,amount,slot:1,inventory:'other'};
        state.payload.other={
            ...(state.payload.other||{}),
            name:String(dropName),
            label:'GROUND BAG',
            slots:Math.max(1,number(state.payload.other?.slots,20)),
            maxweight:number(state.payload.other?.maxweight,100000),
            inventory:{1:dropped}
        };
        state.secondary={1:dropped};
        state.mode='ground';
        state.selected=null;
        renderAll();
    } finally {
        state.busy=false;
    }
}

async function useSelected(){
    if(state.busy||!state.selected||state.selectedSource!=='player')return;
    state.busy=true;
    try{
        await postInventory('UseItem',{inventory:'player',item:state.selected,token:state.payload.invToken});
        if(state.selected?.shouldClose)closeInventory();
    }finally{state.busy=false;}
}
async function giveSelected(){
    if(state.busy||!state.selected||state.selectedSource!=='player')return;
    state.busy=true;
    try{
        await postInventory('GiveItem',{
            item:state.selected,amount:quantity(),slot:state.selected.slot,
            info:state.selected.info,token:state.payload.invToken
        });
    }finally{state.busy=false;}
}
async function dropSelected(){
    if(state.busy||!state.selected||state.selectedSource!=='player')return;
    const originalAmount=Math.max(1,Math.floor(number(state.selected.amount,1)));
    await dropDraggedItem({
        pane:'player',
        item:cloneItem(state.selected),
        sourceSlot:state.selected.slot,
        originalAmount,
        amount:Math.min(quantity(),originalAmount)
    });
}

async function offerSelected(){
    if(state.busy||!state.selected||state.mode!=='trade')return;
    state.busy=true;
    try{
        await postInventory('AddTradeItem',{
            tradeId:state.payload.tradeId,item:state.selected,
            amount:quantity(),token:state.payload.invToken
        });
    }finally{state.busy=false;}
}
async function purchaseSelected(){
    if(state.busy||!state.selected||state.mode!=='shop')return;
    state.busy=true;
    try{
        await postInventory('AttemptPurchase',{
            item:state.selected,amount:quantity(),shop:state.payload.other?.name,
            sourceinvtype:'other',token:state.payload.invToken
        });
    }finally{state.busy=false;}
}

function stableValue(value){
    if(Array.isArray(value))return value.map(stableValue);
    if(value&&typeof value==='object'){
        return Object.keys(value).sort().reduce((output,key)=>{
            output[key]=stableValue(value[key]);
            return output;
        },{});
    }
    return value;
}
function metadataEqual(left,right){
    return JSON.stringify(stableValue(left||{}))===JSON.stringify(stableValue(right||{}));
}

async function handleDrop(targetPane,targetSlot) {
    const drag=state.drag;
    if(state.busy||!drag||!drag.item)return;

    const sourceSlot=Math.max(1,Math.floor(number(drag.sourceSlot||drag.item.slot,0)));
    const targetSlotNumber=Math.max(1,Math.floor(number(targetSlot,0)));
    if(sourceSlot<1||targetSlotNumber<1){state.drag=null;return;}
    if(drag.pane===targetPane&&sourceSlot===targetSlotNumber){state.drag=null;return;}

    if(state.mode==='trade'&&targetPane==='other'){
        state.busy=true;
        try{
            await postInventory('AddTradeItem',{
                tradeId:state.payload.tradeId,item:drag.item,
                amount:Math.min(drag.amount,drag.originalAmount),
                token:state.payload.invToken
            });
        }finally{state.busy=false;}
        return;
    }

    if(state.mode==='shop'&&drag.pane==='other'&&targetPane==='player'){
        state.selected={...drag.item};
        state.selectedSource='other';
        state.quantity=Math.max(1,Math.min(drag.amount,drag.originalAmount));
        state.quantityExplicit=true;
        await purchaseSelected();
        return;
    }

    const fromName=drag.pane==='player'?'player':state.payload.other?.name;
    const toName=targetPane==='player'?'player':state.payload.other?.name;
    if(!fromName||!toName){state.drag=null;return;}

    const sourceMap=drag.pane==='player'?state.primary:state.secondary;
    const targetMap=targetPane==='player'?state.primary:state.secondary;
    const sourceItem=sourceMap[sourceSlot];
    const targetItem=targetMap[targetSlotNumber];
    if(!sourceItem){state.drag=null;return;}

    const originalAmount=Math.max(1,Math.floor(number(sourceItem.amount,drag.originalAmount||1)));
    const moved=Math.min(Math.max(1,Math.floor(number(drag.amount,originalAmount))),originalAmount);
    const sameStack=targetItem
        && targetItem.name===sourceItem.name
        && !sourceItem.unique
        && !targetItem.unique
        && metadataEqual(targetItem.info,sourceItem.info);

    if(targetItem&&!sameStack&&moved!==originalAmount){state.drag=null;return;}

    const fromAmount=Math.max(0,originalAmount-moved);

    // Preserve the original client-side capacity checks. The server remains
    // authoritative, but this prevents a rejected move from looking successful.
    if (drag.pane !== targetPane) {
        const unitWeight = Math.max(0,number(sourceItem.weight,0));
        const incomingWeight = unitWeight * moved;
        if (targetPane === 'player') {
            const maxWeight = Math.max(0,number(state.payload.maxweight,0));
            if (maxWeight > 0 && currentWeight(state.primary) + incomingWeight > maxWeight) {
                await postInventory('PlayDropFail',{token:state.payload.invToken});
                return;
            }
        } else {
            const maxWeight = Math.max(0,number(state.payload.other?.maxweight,0));
            if (maxWeight > 0 && currentWeight(state.secondary) + incomingWeight > maxWeight) {
                await postInventory('PlayDropFail',{token:state.payload.invToken});
                return;
            }
        }
    }

    state.busy=true;
    try{
        const accepted=await postInventory('SetInventoryData',{
            fromInventory:fromName,
            toInventory:toName,
            fromSlot:sourceSlot,
            toSlot:targetSlotNumber,
            fromAmount,
            toAmount:moved,
            token:state.payload.invToken
        });

        if(accepted!==true&&accepted!=='ok'){await postInventory('PlayDropFail',{token:state.payload.invToken});return;}

        if(sameStack){
            targetItem.amount=Math.floor(number(targetItem.amount,0))+moved;
            if(fromAmount>0)sourceItem.amount=fromAmount;
            else delete sourceMap[sourceSlot];
        }else if(!targetItem){
            if(fromAmount===0){
                delete sourceMap[sourceSlot];
                targetMap[targetSlotNumber]={...sourceItem,amount:originalAmount,slot:targetSlotNumber};
            }else{
                sourceItem.amount=fromAmount;
                targetMap[targetSlotNumber]={...sourceItem,amount:moved,slot:targetSlotNumber};
            }
        }else{
            sourceMap[sourceSlot]={...targetItem,slot:sourceSlot};
            targetMap[targetSlotNumber]={...sourceItem,amount:originalAmount,slot:targetSlotNumber};
        }

        state.selected=null;
        renderAll();
    }finally{
        state.busy=false;
        state.drag=null;
    }
}

async function closeInventory(notifyInventory=true) {
    if(!state.open)return;
    if(notifyInventory)await postInventory('CloseInventory',{name:state.payload.other?.name||null});
    state.open=false;state.selected=null;app.classList.add('is-hidden');app.setAttribute('aria-hidden','true');
    await postOwn('close');
}

function resolvePlayerInventory(payload) {
    return payload?.inventory ?? payload?.items ?? payload?.playerInventory
        ?? payload?.player?.inventory ?? payload?.player?.items ?? payload?.data?.inventory;
}

function resolveOtherInventory(payload) {
    return payload?.other?.inventory ?? payload?.other?.items ?? payload?.otherInventory
        ?? payload?.secondary?.inventory ?? payload?.secondary?.items
        ?? payload?.stash?.inventory ?? payload?.ground?.inventory;
}

function openPayload(payload) {
    state.payload=parseMaybeJson(payload)||{};state.mode=modeFromPayload(state.payload);
    state.primary=normalizeItems(resolvePlayerInventory(state.payload));state.secondary=normalizeItems(resolveOtherInventory(state.payload));
    state.tradeData=state.payload.tradeData||null;state.selected=null;state.category='all';state.search='';state.quantity=1;state.quantityExplicit=false;state.busy=false;state.open=true;
    state.hotbarItems=normalizeItems(state.payload.hotbar||{});
    searchInput.value='';app.classList.remove('is-hidden');app.setAttribute('aria-hidden','false');renderAll();
    requestAnimationFrame(()=>requestAnimationFrame(()=>postOwn('opened',{mode:state.mode})));
}

function updatePayload(payload) {
    if(!payload)return;
    const event=payload.event;
    if(event==='toggleHotbar'){state.hotbarItems=normalizeItems(payload.items);hotbarOnly.classList.toggle('is-hidden',payload.open!==true);hotbarOnly.setAttribute('aria-hidden',payload.open===true?'false':'true');renderHotbar(hotbarOnly,state.hotbarItems);return;}
    if(event==='updateHotbar'){state.hotbarItems=normalizeItems(payload.items);renderHotbar();if(!hotbarOnly.classList.contains('is-hidden'))renderHotbar(hotbarOnly,state.hotbarItems);return;}
    if(event==='hotbarUsed'){document.querySelectorAll(`.hotbar-slot[data-slot="${payload.slot}"]`).forEach(el=>{el.classList.remove('used');void el.offsetWidth;el.classList.add('used');});return;}
    if(event==='itemBox'){showItemBox(payload);return;}
    if(event==='pauseState'&&payload.open){closeInventory(false);return;}
    if(event==='inventory'){
        state.primary=normalizeItems(resolvePlayerInventory(payload));
        state.payload={...state.payload,...payload};state.selected=null;
        renderAll();return;
    }
    if(event==='trade'){state.tradeData=payload.tradeData||{};state.payload={...state.payload,...payload};renderTrade();return;}
    if(event==='cancelTrade'||event==='completeTrade'){closeInventory(false);return;}
    state.payload={...state.payload,...payload};
    const playerUpdate=resolvePlayerInventory(payload);
    const otherUpdate=resolveOtherInventory(payload);
    if(playerUpdate!==undefined)state.primary=normalizeItems(playerUpdate);
    if(otherUpdate!==undefined)state.secondary=normalizeItems(otherUpdate);
    if(state.open)renderAll();
}

function showItemBox(payload) {
    clearTimeout(state.itemBoxTimer);
    const item=payload.item||{};const type=payload.type||'info';const amount=payload.amount||item.amount||1;
    itemBox.innerHTML=`<b>${escapeText(item.label||item.name||'Item')}</b><small>${escapeText(type)} ×${escapeText(amount)}</small>`;
    itemBox.classList.remove('is-hidden');itemBox.setAttribute('aria-hidden','false');
    state.itemBoxTimer=setTimeout(()=>{itemBox.classList.add('is-hidden');itemBox.setAttribute('aria-hidden','true');},2600);
}

closeButton.addEventListener('click',()=>closeInventory(true));
searchInput.addEventListener('input',()=>{state.search=searchInput.value||'';renderGrids();});
$('quantityMinus').addEventListener('click',()=>setQuantity(quantity()-1));
$('quantityPlus').addEventListener('click',()=>setQuantity(quantity()+1));
$('quantityHalf').addEventListener('click',()=>setQuantity(Math.ceil(number(state.selected?.amount,1)/2)));
$('quantityMax').addEventListener('click',()=>setQuantity(number(state.selected?.amount,1)));
$('quantityInput').addEventListener('change',()=>setQuantity(quantity()));
document.querySelectorAll('[data-action]').forEach(button=>button.addEventListener('click',()=>{
    const action=button.dataset.action;
    if(action==='use')useSelected();else if(action==='give')giveSelected();else if(action==='drop')dropSelected();else if(action==='transfer')transferSelected();else if(action==='trade')offerSelected();else if(action==='purchase')purchaseSelected();
}));
$('acceptTrade').addEventListener('click',()=>postInventory('ConfirmTrade',{tradeId:state.payload.tradeId,token:state.payload.invToken}));
$('cancelTrade').addEventListener('click',()=>postInventory('CancelTrade',{tradeId:state.payload.tradeId,token:state.payload.invToken}));
window.addEventListener('mousemove',(event)=>updatePointerDrag(event));
window.addEventListener('mouseup',(event)=>finishPointerDrag(event));
window.addEventListener('blur',()=>{state.drag=null;removeDragGhost();});
window.addEventListener('keydown',event=>{if(!state.open)return;if(event.key==='Escape'||event.key==='Backspace'){event.preventDefault();closeInventory(true);}});
window.addEventListener('message',event=>{const data=event.data||{};if(data.action==='openPayload'&&data.payload)openPayload(data.payload);else if(data.action==='updatePayload'&&data.payload)updatePayload(data.payload);else if(data.action==='close'){state.open=false;state.selected=null;state.drag=null;removeDragGhost();app.classList.add('is-hidden');app.setAttribute('aria-hidden','true');}});
postOwn('ready');
})();