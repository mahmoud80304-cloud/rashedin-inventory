
import React,{useEffect,useMemo,useRef,useState} from 'react';
import{createRoot}from'react-dom/client';
import{createClient}from'@supabase/supabase-js';
import'./style.css';

const url=import.meta.env.VITE_SUPABASE_URL;
const anon=import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase=url&&anon?createClient(url,anon):null;

function App(){
  const [session,setSession]=useState(null);
  const [role,setRole]=useState('');
  const [items,setItems]=useState([]);
  const [moves,setMoves]=useState([]);
  const [tab,setTab]=useState('items');
  const [search,setSearch]=useState('');
  const [categoryFilter,setCategoryFilter]=useState('الكل');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [form,setForm]=useState({name:'',category:'غير مصنف',unit:'قطعة',min_qty:0,quantity:0});
  const [move,setMove]=useState({product_id:'',kind:'in',quantity:1,note:''});
  const [edit,setEdit]=useState(null);
  const [employeeName,setEmployeeName]=useState('');
  const [nameBusy,setNameBusy]=useState(false);
  const [openingValues,setOpeningValues]=useState({});
  const [openingSaving,setOpeningSaving]=useState('');
  const [clearBusy,setClearBusy]=useState(false);
  const [categorySavingId,setCategorySavingId]=useState(null);

  const [auditLogs,setAuditLogs]=useState([]);
  const [auditBusy,setAuditBusy]=useState(false);

  // نافذة إدخال اسم الموظف داخل النظام
  const [namePromptOpen,setNamePromptOpen]=useState(false);
  const [namePromptValue,setNamePromptValue]=useState('');
  const [namePromptBusy,setNamePromptBusy]=useState(false);
  const nameResolver=useRef(null);

  const today=new Date();
  const todayString=[
    today.getFullYear(),
    String(today.getMonth()+1).padStart(2,'0'),
    String(today.getDate()).padStart(2,'0')
  ].join('-');

  const [dateFrom,setDateFrom]=useState(
    `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-01`
  );
  const [dateTo,setDateTo]=useState(todayString);
  const [reportMoves,setReportMoves]=useState([]);
  const [reportBusy,setReportBusy]=useState(false);
  const [reportLoaded,setReportLoaded]=useState(false);

  useEffect(()=>{
    if(!supabase)return;
    supabase.auth.getSession().then(({data})=>setSession(data.session));
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_e,s)=>setSession(s));
    return ()=>subscription.unsubscribe();
  },[]);

  async function load(){
    if(!supabase||!session)return;

    const [p,m]=await Promise.all([
      supabase.from('products').select('*').order('name'),
      supabase.from('stock_movements').select('*,products(name)').order('created_at',{ascending:false}).limit(200)
    ]);

    if(p.error)setError(p.error.message);
    else{
      const hydrated=await Promise.all(p.data.map(async item=>{
        if(!item.image_url)return item;
        const {data}=await supabase.storage.from('product-photos').createSignedUrl(item.image_url,3600);
        return {...item,photo_display_url:data?.signedUrl||''};
      }));

      setItems(hydrated);

      setOpeningValues(prev=>{
        const next={...prev};
        hydrated.forEach(item=>{
          if(next[item.id]===undefined)next[item.id]=String(item.quantity??0);
        });
        return next;
      });
    }

    if(m.error)setError(m.error.message);
    else{
      const {data:profiles,error:profilesError}=await supabase
        .from('employee_profiles')
        .select('user_id,full_name');

      if(profilesError)setError(profilesError.message);

      const namesByUser=Object.fromEntries((profiles||[]).map(x=>[x.user_id,x.full_name]));

      setMoves(m.data.map(x=>({
        ...x,
        employee_name:namesByUser[x.created_by]||'لم يسجل الاسم'
      })));
    }
  }

  useEffect(()=>{load()},[session]);

  useEffect(()=>{
    if(!session)return;

    supabase.from('employee_profiles')
      .select('full_name')
      .eq('user_id',session.user.id)
      .maybeSingle()
      .then(({data,error})=>{
        if(error)setError(error.message);
        else if(data)setEmployeeName(data.full_name);
      });
  },[session]);

  useEffect(()=>{
    if(!session)return;

    supabase.from('user_roles')
      .select('role')
      .eq('user_id',session.user.id)
      .single()
      .then(({data,error})=>{
        if(error)setError(error.message);
        else setRole(data.role);
      });
  },[session]);

  // فتح نافذة طلب الاسم قبل تنفيذ العملية
  async function requireEmployeeName(){
    if(!session){
      setError('يجب تسجيل الدخول أولاً');
      return false;
    }

    if(nameResolver.current)return false;

    setError('');
    setNamePromptValue(employeeName||'');
    setNamePromptOpen(true);

    return await new Promise(resolve=>{
      nameResolver.current=resolve;
    });
  }

  // إغلاق النافذة وإرجاع نتيجة العملية المنتظرة
  function finishNamePrompt(result){
    const resolve=nameResolver.current;
    nameResolver.current=null;
    setNamePromptOpen(false);
    setNamePromptBusy(false);
    if(resolve)resolve(result);
  }

  // حفظ الاسم ثم السماح بتنفيذ العملية
  async function confirmEmployeeName(e){
    e.preventDefault();

    const cleanName=namePromptValue.trim();

    if(!cleanName){
      setError('كتابة اسم الموظف مطلوبة لتنفيذ العملية');
      return;
    }

    setNamePromptBusy(true);
    setError('');

    const {error}=await supabase.from('employee_profiles').upsert({
      user_id:session.user.id,
      full_name:cleanName
    });

    if(error){
      setNamePromptBusy(false);
      setError('تعذر حفظ اسم الموظف: '+error.message);
      return;
    }

    setEmployeeName(cleanName);
    finishNamePrompt(true);
  }

  function cancelNamePrompt(){
    if(namePromptBusy)return;
    finishNamePrompt(false);
  }

  // تحميل سجل المراقبة للمدير فقط
  async function loadAudit(){
    if(role!=='admin')return;

    setAuditBusy(true);
    setError('');

    const {data,error}=await supabase
      .from('audit_log')
      .select('*')
      .order('created_at',{ascending:false})
      .limit(300);

    setAuditBusy(false);

    if(error){
      setError(error.message);
      return;
    }

    setAuditLogs(data||[]);
  }

  useEffect(()=>{
    if(session&&role==='admin'&&tab==='audit'){
      loadAudit();
    }
  },[session,role,tab]);

  async function saveEmployeeName(e){
    e.preventDefault();

    const cleanName=employeeName.trim();

    if(!cleanName){
      setError('اكتب اسم الموظف أولاً');
      return;
    }

    setNameBusy(true);
    setError('');

    const {error}=await supabase.from('employee_profiles').upsert({
      user_id:session.user.id,
      full_name:cleanName
    });

    setNameBusy(false);

    if(error)setError(error.message);
    else{
      setEmployeeName(cleanName);
      load();
      alert('تم حفظ اسم الموظف');
    }
  }

  async function login(e){
    e.preventDefault();
    setBusy(true);
    setError('');

    const fd=new FormData(e.currentTarget);

    const {error}=await supabase.auth.signInWithPassword({
      email:fd.get('email'),
      password:fd.get('password')
    });

    setBusy(false);

    if(error)setError(error.message);
  }

  async function add(e){
    e.preventDefault();

    if(!(await requireEmployeeName()))return;

    setBusy(true);
    setError('');

    const {error}=await supabase.from('products').insert({
      ...form,
      name:form.name.trim(),
      category:form.category||'غير مصنف',
      min_qty:Number(form.min_qty),
      quantity:Number(form.quantity)
    });

    setBusy(false);

    if(error)setError(error.message);
    else{
      setForm({name:'',category:'غير مصنف',unit:'قطعة',min_qty:0,quantity:0});
      await load();
      alert('تمت إضافة الصنف وتسجيل العملية');
    }
  }

  async function updateCategory(item,newCategory){
    if(role==='viewer'||item.category===newCategory)return;

    if(!(await requireEmployeeName()))return;

    setCategorySavingId(item.id);
    setError('');

    const {error}=await supabase.from('products')
      .update({category:newCategory})
      .eq('id',item.id);

    setCategorySavingId(null);

    if(error){
      setError(error.message);
      return;
    }

    setItems(prev=>prev.map(x=>x.id===item.id?{...x,category:newCategory}:x));
    await loadAuditIfVisible();
    alert('تم تعديل التصنيف وتسجيل العملية');
  }

  async function loadAuditIfVisible(){
    if(role==='admin'&&tab==='audit')await loadAudit();
  }

  async function saveEdit(e){
    e.preventDefault();

    if(!(await requireEmployeeName()))return;

    setBusy(true);
    setError('');

    const currentQty=Number(items.find(x=>x.id===edit.id)?.quantity??0);
    const newQty=Number(edit.quantity??currentQty);

    const {error:updateError}=await supabase.from('products')
      .update({
        name:edit.name.trim(),
        category:edit.category||'غير مصنف',
        unit:edit.unit,
        min_qty:Number(edit.min_qty)
      })
      .eq('id',edit.id);

    if(updateError){
      setBusy(false);
      setError(updateError.message);
      return;
    }

    if(role==='admin'&&newQty!==currentQty){
      const {error:movementError}=await supabase.rpc('record_stock_movement',{
        p_product_id:edit.id,
        p_kind:'adjust',
        p_quantity:newQty,
        p_note:`تسوية تلقائية من تعديل الصنف: الرصيد السابق ${currentQty}، الرصيد الجديد ${newQty}`
      });

      if(movementError){
        setBusy(false);
        setError(movementError.message);
        return;
      }
    }

    setBusy(false);
    setEdit(null);
    await load();
    await loadAuditIfVisible();
    alert('تم تعديل الصنف وتسجيل العملية');
  }

  // حذف الصنف نهائياً مع حركاته: المدير فقط
  async function deleteProduct(id,name){
    if(role!=='admin'){
      setError('الحذف مسموح للمدير فقط');
      return;
    }

    const confirmed=window.confirm(
      `هل أنت متأكد من حذف الصنف "${name}" وكل حركاته المخزنية؟ لا يمكن التراجع عن الحذف.`
    );

    if(!confirmed)return;

    if(!(await requireEmployeeName()))return;

    setBusy(true);
    setError('');

    const {error}=await supabase.rpc('delete_product_completely',{
      p_product_id:id
    });

    setBusy(false);

    if(error){
      setError(error.message);
      return;
    }

    setEdit(null);
    await load();
    await loadAuditIfVisible();
    alert('تم حذف الصنف وكل حركاته وتسجيل العملية');
  }

  // اعتماد الرصيد الفعلي لصنف واحد كتسوية جرد افتتاحي
  async function saveOpeningCount(item){
    if(role!=='admin')return;

    const raw=openingValues[item.id];
    const actual=Number(raw);

    if(raw===''||!Number.isFinite(actual)||actual<0){
      setError('اكتب كمية صحيحة لا تقل عن صفر للصنف '+item.name);
      return;
    }

    const current=Number(item.quantity||0);

    if(actual===current){
      alert('الكمية مطابقة للرصيد الحالي، لا توجد تسوية مطلوبة.');
      return;
    }

    if(!(await requireEmployeeName()))return;

    setOpeningSaving(item.id);
    setError('');

    const {error}=await supabase.rpc('record_stock_movement',{
      p_product_id:item.id,
      p_kind:'adjust',
      p_quantity:actual,
      p_note:`جرد افتتاحي: اعتماد الرصيد الفعلي ${actual} بدلاً من ${current}`
    });

    setOpeningSaving('');

    if(error){
      setError(error.message);
      return;
    }

    await load();
    await loadAuditIfVisible();
    alert('تم اعتماد الرصيد الفعلي للصنف: '+item.name);
  }

  async function clearTestMovements(){
    if(role!=='admin')return;

    const confirmed=window.confirm(
      'تحذير: سيتم حذف جميع سجلات الحركات الحالية نهائياً، مع بقاء أرصدة الأصناف كما هي. لا يمكن التراجع. هل راجعت الأرصدة واعتمدت الجرد الافتتاحي لكل الأصناف؟'
    );

    if(!confirmed)return;

    if(!(await requireEmployeeName()))return;

    setClearBusy(true);
    setError('');

    const {error}=await supabase.rpc('clear_test_stock_movements');

    setClearBusy(false);

    if(error){
      setError(error.message);
      return;
    }

    await load();
    setReportMoves([]);
    setReportLoaded(false);
    await loadAudit();

    alert('تم مسح سجل الحركات القديم وتسجيل عملية المسح. الأرصدة الحالية لم تتغير.');
  }

  async function uploadPhoto(id,file){
    if(!file)return;

    if(!(await requireEmployeeName()))return;

    const ext=file.name.split('.').pop().toLowerCase();
    const path=`${id}/${crypto.randomUUID()}.${ext}`;

    const {error:upErr}=await supabase.storage
      .from('product-photos')
      .upload(path,file,{upsert:false});

    if(upErr){
      setError(upErr.message);
      return;
    }

    const {error}=await supabase.from('products')
      .update({image_url:path})
      .eq('id',id);

    if(error)setError(error.message);
    else{
      await loadAuditIfVisible();
      alert('تم تغيير الصورة وتسجيل العملية');
    }

    await load();
  }

  async function doMove(e){
    e.preventDefault();

    if(!(await requireEmployeeName()))return;

    setBusy(true);
    setError('');

    const {error}=await supabase.rpc('record_stock_movement',{
      p_product_id:move.product_id,
      p_kind:move.kind,
      p_quantity:Number(move.quantity),
      p_note:move.note||''
    });

    setBusy(false);

    if(error)setError(error.message);
    else{
      setMove({product_id:'',kind:'in',quantity:1,note:''});
      await load();
      await loadAuditIfVisible();
      alert('تم حفظ الحركة وتسجيل اسم الموظف');
    }
  }

  async function loadReport(e){
    e.preventDefault();

    if(!dateFrom||!dateTo){
      setError('اختار تاريخ البداية والنهاية');
      return;
    }

    if(dateFrom>dateTo){
      setError('تاريخ البداية يجب أن يكون قبل تاريخ النهاية');
      return;
    }

    setReportBusy(true);
    setError('');
    setReportLoaded(false);

    const start=new Date(`${dateFrom}T00:00:00`);
    const end=new Date(`${dateTo}T00:00:00`);
    end.setDate(end.getDate()+1);

    const {data,error}=await supabase
      .from('stock_movements')
      .select('*,products(name)')
      .gte('created_at',start.toISOString())
      .lt('created_at',end.toISOString())
      .order('created_at',{ascending:false});

    setReportBusy(false);

    if(error){
      setError(error.message);
      return;
    }

    setReportMoves(data||[]);
    setReportLoaded(true);
  }

  // تجهيز وتنزيل ملفات CSV المتوافقة مع Excel
  function exportCSV(filename,headers,rows){
    const escapeCSV=value=>
      `"${String(value??'').replace(/"/g,'""')}"`;

    const csv='\uFEFF'+[
      headers.map(escapeCSV).join(','),
      ...rows.map(row=>row.map(escapeCSV).join(','))
    ].join('\r\n');

    const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
    const fileURL=URL.createObjectURL(blob);
    const link=document.createElement('a');

    link.href=fileURL;
    link.download=filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(fileURL);
  }

  function exportItems(){
    exportCSV(
      'تقرير-الأصناف.csv',
      ['اسم الصنف','التصنيف','الوحدة','الرصيد الحالي','الحد الأدنى'],
      items.map(x=>[
        x.name,
        x.category||'غير مصنف',
        x.unit,
        x.quantity,
        x.min_qty
      ])
    );
  }

  function exportLowStock(){
    exportCSV(
      'تقرير-النواقص.csv',
      ['اسم الصنف','التصنيف','الوحدة','الرصيد الحالي','الحد الأدنى','العجز'],
      lowStock.map(x=>[
        x.name,
        x.category||'غير مصنف',
        x.unit,
        x.quantity,
        x.min_qty,
        Number(x.min_qty)-Number(x.quantity)
      ])
    );
  }

  function exportMovements(){
    if(!reportLoaded){
      setError('اعرض تقرير الحركات أولاً');
      return;
    }

    exportCSV(
      'تقرير-الحركات.csv',
      ['التاريخ','الصنف','نوع الحركة','الكمية','ملاحظات'],
      reportMoves.map(x=>[
        new Date(x.created_at).toLocaleString('ar-EG'),
        x.products?.name||'غير معروف',
        ({in:'وارد',out:'صرف',adjust:'تسوية'})[x.kind]||x.kind,
        x.quantity,
        x.note||''
      ])
    );
  }

  const filtered=useMemo(
    ()=>items.filter(x=>
      x.name.toLowerCase().includes(search.toLowerCase()) &&
      (categoryFilter==='الكل' || (x.category||'غير مصنف')===categoryFilter)
    ),
    [items,search,categoryFilter]
  );

  const lowStock=items.filter(
    x=>Number(x.quantity)<Number(x.min_qty)
  );

  const totalIn=reportMoves
    .filter(x=>x.kind==='in')
    .reduce((s,x)=>s+Number(x.quantity),0);

  const totalOut=reportMoves
    .filter(x=>x.kind==='out')
    .reduce((s,x)=>s+Number(x.quantity),0);

  const auditOperationName={
    INSERT:'إضافة',
    UPDATE:'تعديل',
    DELETE:'حذف'
  };

  const auditTableName={
    products:'الأصناف',
    stock_movements:'حركات المخزون'
  };

  if(!supabase)return <main className="wrap">
    <header>
      <div>
        <h1>الراشدين للسياحة</h1>
        <p>نظام إدارة المخازن المركزي</p>
      </div>
    </header>
    <section className="card">
      <h2>يلزم إعداد الاتصال بقاعدة البيانات</h2>
      <p>أنشئي مشروع Supabase، ثم ضعي رابط المشروع ومفتاح anon في ملف .env.local كما هو موضح في دليل التشغيل.</p>
      <p>لا تضعي service_role key داخل هذا الموقع أو تشاركيه مع أي شخص.</p>
    </section>
  </main>;

  if(!session)return <main className="login">
    <header>
      <h1>الراشدين للسياحة</h1>
      <p>تسجيل دخول نظام المخازن</p>
    </header>
    <form className="card" onSubmit={login}>
      <label>البريد الإلكتروني<input name="email" type="email" required/></label>
      <label>كلمة المرور<input name="password" type="password" required/></label>
      <button disabled={busy}>دخول</button>
      {error&&<p className="error">{error}</p>}
    </form>
  </main>;

  return (
    <main className="wrap">
      <header>
        <div>
          <h1>الراشدين للسياحة</h1>
          <p>نظام إدارة المخازن المركزي</p>
          <p>الصلاحية: {
            role==='admin'?'مدير النظام':
            role==='storekeeper'?'أمين المخزن':
            role==='viewer'?'مشاهدة فقط':'جارٍ تحميل الصلاحية...'
          }</p>
        </div>

        <button className="light" onClick={()=>supabase.auth.signOut()}>
          تسجيل خروج
        </button>
      </header>

      <section className="card">
        <h2>بيانات الموظف</h2>
        <form className="grid" onSubmit={saveEmployeeName}>
          <label>اسم الموظف<input required value={employeeName} onChange={e=>setEmployeeName(e.target.value)} placeholder="اكتب اسمك كما سيظهر في سجل الحركات"/></label>
          <button disabled={nameBusy}>{nameBusy?'جارٍ الحفظ...':'حفظ الاسم'}</button>
        </form>
      </section>

      <section className="stats">
        <div className="card"><small>عدد الأصناف</small><b>{items.length}</b></div>
        <div className="card"><small>إجمالي الرصيد</small><b>{items.reduce((s,x)=>s+Number(x.quantity),0)}</b></div>
        <div className="card"><small>تحت الحد الأدنى</small><b>{lowStock.length}</b></div>
      </section>

      <nav>
        {[
          ['items','الأصناف والجرد'],
          ...(role!=='viewer'?[['movement','إضافة وصرف']]:[]),
          ['history','سجل الحركات'],
          ...(role==='admin'?[['opening','الجرد الافتتاحي'],['reports','تقارير المخزون'],['audit','سجل المراقبة']]:[])
        ].map(([k,v])=>
          <button
            className={tab===k?'selected':''}
            onClick={()=>setTab(k)}
            key={k}
          >
            {v}
          </button>
        )}
      </nav>

      {error&&<p className="error">{error}</p>}

      {tab==='items'&&<>
        {role!=='viewer'&&<section className="card">
          <h2>إضافة صنف</h2>
          <form className="grid" onSubmit={add}>
            <label>اسم الصنف<input required value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>

            <label>التصنيف
              <select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}>
                <option value="غير مصنف">غير مصنف</option>
                <option value="رجالي">رجالي</option>
                <option value="حريمي">حريمي</option>
                <option value="علقات ومطبوعات">علقات ومطبوعات</option>
                <option value="شنط">شنط</option>
                <option value="شنطة أحذية">شنطة أحذية</option>
              </select>
            </label>

            <label>الوحدة
              <select value={form.unit} onChange={e=>setForm({...form,unit:e.target.value})}>
                {['قطعة','شنطة','كرتونة','طقم','متر','أخرى'].map(x=><option key={x}>{x}</option>)}
              </select>
            </label>

            <label>الحد الأدنى<input type="number" min="0" value={form.min_qty} onChange={e=>setForm({...form,min_qty:e.target.value})}/></label>

            {role==='admin'&&<label>الرصيد الابتدائي<input type="number" min="0" step="any" value={form.quantity} onChange={e=>setForm({...form,quantity:e.target.value})}/></label>}

            <button disabled={busy}>إضافة الصنف</button>
          </form>
        </section>}

        <section className="card">
          <h2>الأصناف</h2>
          <input placeholder="بحث باسم الصنف..." value={search} onChange={e=>setSearch(e.target.value)}/>

          <label>عرض التصنيف
            <select value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}>
              <option value="الكل">كل الأصناف</option>
              <option value="رجالي">رجالي فقط</option>
              <option value="حريمي">حريمي فقط</option>
              <option value="علقات ومطبوعات">علقات ومطبوعات فقط</option>
              <option value="شنط">شنط فقط</option>
              <option value="شنطة أحذية">شنطة أحذية فقط</option>
              <option value="غير مصنف">غير مصنف</option>
            </select>
          </label>

          <div className="tablebox">
            <table>
              <thead>
                <tr>
                  <th>الصورة</th><th>الصنف</th><th>التصنيف</th><th>الوحدة</th><th>الرصيد</th><th>الحد الأدنى</th><th>إجراءات</th>
                </tr>
              </thead>

              <tbody>
                {filtered.map(x=><tr key={x.id}>
                  <td>
                    {x.photo_display_url?<img className="thumb" src={x.photo_display_url}/>:<span className="placeholder">بدون صورة</span>}

                    {role!=='viewer'&&
                      <input
                        aria-label="رفع صورة الصنف"
                        type="file"
                        accept="image/*"
                        onChange={e=>{
                          uploadPhoto(x.id,e.target.files?.[0]);
                          e.target.value='';
                        }}
                      />
                    }
                  </td>

                  <td>{x.name}</td>

                  <td>
                    {role!=='viewer'?
                      <select
                        aria-label={'تصنيف '+x.name}
                        value={x.category||'غير مصنف'}
                        disabled={categorySavingId===x.id}
                        onChange={e=>updateCategory(x,e.target.value)}
                      >
                        <option value="غير مصنف">غير مصنف</option>
                        <option value="رجالي">رجالي</option>
                        <option value="حريمي">حريمي</option>
                        <option value="علقات ومطبوعات">علقات ومطبوعات</option>
                        <option value="شنط">شنط</option>
                        <option value="شنطة أحذية">شنطة أحذية</option>
                      </select>
                    : (x.category||'غير مصنف')}
                  </td>

                  <td>{x.unit}</td>
                  <td>{x.quantity}</td>
                  <td>{x.min_qty}</td>

                  <td>
                    {role!=='viewer'&&<>
                      <button type="button" className="light" onClick={()=>setEdit({...x})}>
                        تعديل
                      </button>

                      {role==='admin'&&
                        <button
                          type="button"
                          onClick={()=>deleteProduct(x.id,x.name)}
                          disabled={busy}
                          style={{background:'#dc2626',color:'#fff',marginRight:'5px'}}
                        >
                          حذف
                        </button>
                      }
                    </>}
                  </td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </section>
      </>}

      {tab==='movement'&&role!=='viewer'&&<section className="card">
        <h2>تسجيل حركة مخزنية</h2>

        <form className="grid" onSubmit={doMove}>
          <label>الصنف
            <select required value={move.product_id} onChange={e=>setMove({...move,product_id:e.target.value})}>
              <option value="">اختاري صنفاً</option>
              {items.map(x=><option key={x.id} value={x.id}>{x.name} — الرصيد {x.quantity}</option>)}
            </select>
          </label>

          <label>نوع الحركة
            <select value={move.kind} onChange={e=>setMove({...move,kind:e.target.value})}>
              <option value="in">وارد</option>
              <option value="out">صرف</option>
              <option value="adjust">تسوية إلى الرصيد الفعلي</option>
            </select>
          </label>

          <label>الكمية<input type="number" min="0.01" step="any" required value={move.quantity} onChange={e=>setMove({...move,quantity:e.target.value})}/></label>
          <label>ملاحظات<input value={move.note} onChange={e=>setMove({...move,note:e.target.value})}/></label>
          <button disabled={busy}>حفظ الحركة</button>
        </form>
      </section>}

      {tab==='opening'&&role==='admin'&&<section className="card">
        <h2>الجرد الافتتاحي</h2>
        <p>عدّ الكمية الموجودة فعلياً في المخزن لكل صنف، واكتبها هنا ثم اضغط اعتماد. سيتم تحديث رصيد الصنف وتسجيل تسوية جرد افتتاحي.</p>
        <p><strong>مهم:</strong> لا تضغط مسح سجل الحركات إلا بعد مراجعة واعتماد الكميات الفعلية لكل الأصناف.</p>

        <div className="tablebox">
          <table>
            <thead>
              <tr><th>الصنف</th><th>الوحدة</th><th>الرصيد الحالي بالنظام</th><th>الكمية الفعلية بعد العد</th><th>اعتماد</th></tr>
            </thead>

            <tbody>
              {items.map(item=><tr key={item.id}>
                <td>{item.name}</td>
                <td>{item.unit}</td>
                <td>{item.quantity}</td>

                <td>
                  <input
                    aria-label={'الكمية الفعلية '+item.name}
                    type="number"
                    min="0"
                    step="any"
                    value={openingValues[item.id]??''}
                    onChange={e=>setOpeningValues({...openingValues,[item.id]:e.target.value})}
                  />
                </td>

                <td>
                  <button
                    type="button"
                    disabled={openingSaving===item.id||busy}
                    onClick={()=>saveOpeningCount(item)}
                  >
                    {openingSaving===item.id?'جارٍ الاعتماد...':'اعتماد الكمية'}
                  </button>
                </td>
              </tr>)}
            </tbody>
          </table>
        </div>

        <hr/>
        <h3>تنظيف سجل الاختبارات</h3>
        <p>بعد الانتهاء من الجرد الافتتاحي لكل الأصناف، يمكنك حذف سجلات الحركات القديمة. هذا الإجراء لا يغيّر أرصدة الأصناف.</p>

        <button
          type="button"
          disabled={clearBusy||busy||items.length===0}
          onClick={clearTestMovements}
          style={{background:'#dc2626',color:'#fff'}}
        >
          {clearBusy?'جارٍ مسح السجل...':'مسح جميع حركات الاختبار القديمة'}
        </button>
      </section>}

      {tab==='history'&&<section className="card">
        <h2>سجل الحركات</h2>

        <div className="tablebox">
          <table>
            <thead>
              <tr><th>التاريخ</th><th>الصنف</th><th>الحركة</th><th>الكمية</th><th>الموظف</th><th>ملاحظات</th></tr>
            </thead>

            <tbody>
              {moves.map(x=><tr key={x.id}>
                <td>{new Date(x.created_at).toLocaleString('ar-EG')}</td>
                <td>{x.products?.name}</td>
                <td>{({in:'وارد',out:'صرف',adjust:'تسوية'})[x.kind]}</td>
                <td>{x.quantity}</td>
                <td>{x.employee_name}</td>
                <td>{x.note}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </section>}

      {tab==='reports'&&role==='admin'&&<section className="card">
        <h2>تقارير المخزون</h2>

        <div className="grid">
          <button type="button" onClick={exportItems}>تنزيل تقرير الأصناف Excel</button>
          <button type="button" onClick={exportLowStock}>تنزيل تقرير النواقص Excel</button>
          <button type="button" onClick={exportMovements} disabled={!reportLoaded}>تنزيل تقرير الحركات Excel</button>
        </div>

        <section className="stats">
          <div className="card"><small>إجمالي الأصناف</small><b>{items.length}</b></div>
          <div className="card"><small>الأصناف الناقصة</small><b>{lowStock.length}</b></div>
          <div className="card"><small>إجمالي الوارد خلال الفترة</small><b>{reportLoaded?totalIn:'-'}</b></div>
          <div className="card"><small>إجمالي الصرف خلال الفترة</small><b>{reportLoaded?totalOut:'-'}</b></div>
        </section>

        <h3>الأصناف الناقصة عن الحد الأدنى</h3>

        <div className="tablebox">
          <table>
            <thead>
              <tr><th>الصنف</th><th>الوحدة</th><th>الرصيد الحالي</th><th>الحد الأدنى</th><th>العجز</th></tr>
            </thead>

            <tbody>
              {lowStock.length===0?
                <tr><td colSpan="5">لا توجد أصناف ناقصة</td></tr>:
                lowStock.map(x=><tr key={x.id}>
                  <td>{x.name}</td>
                  <td>{x.unit}</td>
                  <td>{x.quantity}</td>
                  <td>{x.min_qty}</td>
                  <td>{Number(x.min_qty)-Number(x.quantity)}</td>
                </tr>)
              }
            </tbody>
          </table>
        </div>

        <h3>تقرير الحركات خلال فترة</h3>

        <form className="grid" onSubmit={loadReport}>
          <label>من تاريخ
            <input type="date" required value={dateFrom} onChange={e=>setDateFrom(e.target.value)}/>
          </label>

          <label>إلى تاريخ
            <input type="date" required value={dateTo} onChange={e=>setDateTo(e.target.value)}/>
          </label>

          <button disabled={reportBusy}>
            {reportBusy?'جارٍ استخراج التقرير...':'عرض التقرير'}
          </button>
        </form>

        {reportLoaded&&<>
          <p>
            عدد الحركات: <b>{reportMoves.length}</b>
            {' | '}
            الوارد: <b>{totalIn}</b>
            {' | '}
            الصرف: <b>{totalOut}</b>
          </p>

          <div className="tablebox">
            <table>
              <thead>
                <tr><th>التاريخ</th><th>الصنف</th><th>نوع الحركة</th><th>الكمية</th><th>ملاحظات</th></tr>
              </thead>

              <tbody>
                {reportMoves.length===0?
                  <tr><td colSpan="5">لا توجد حركات خلال الفترة المحددة</td></tr>:
                  reportMoves.map(x=><tr key={x.id}>
                    <td>{new Date(x.created_at).toLocaleString('ar-EG')}</td>
                    <td>{x.products?.name||'غير معروف'}</td>
                    <td>{({in:'وارد',out:'صرف',adjust:'تسوية'})[x.kind]||x.kind}</td>
                    <td>{x.quantity}</td>
                    <td>{x.note||'-'}</td>
                  </tr>)
                }
              </tbody>
            </table>
          </div>
        </>}
      </section>}

      {tab==='audit'&&role==='admin'&&<section className="card">
        <h2>سجل المراقبة</h2>
        <p>يعرض عمليات إضافة وتعديل وحذف الأصناف وحركات المخزون، مع اسم الموظف والتوقيت والتفاصيل المسجلة.</p>

        <button type="button" className="light" onClick={loadAudit} disabled={auditBusy}>
          {auditBusy?'جارٍ تحديث السجل...':'تحديث سجل المراقبة'}
        </button>

        {auditBusy?
          <p>جارٍ تحميل سجل المراقبة...</p>:
          auditLogs.length===0?
            <p>لا توجد عمليات مسجلة حتى الآن.</p>:
            <div className="tablebox">
              <table>
                <thead>
                  <tr>
                    <th>التاريخ والوقت</th>
                    <th>الموظف</th>
                    <th>العملية</th>
                    <th>القسم</th>
                    <th>التفاصيل</th>
                  </tr>
                </thead>

                <tbody>
                  {auditLogs.map(x=><tr key={x.id}>
                    <td>{new Date(x.created_at).toLocaleString('ar-EG')}</td>
                    <td>{x.employee_name||'لم يسجل الاسم'}</td>
                    <td>{auditOperationName[x.operation]||x.operation}</td>
                    <td>{auditTableName[x.table_name]||x.table_name}</td>
                    <td>
                      <details>
                        <summary>عرض التفاصيل</summary>

                        {x.old_data&&<>
                          <strong>البيانات السابقة:</strong>
                          <pre style={{whiteSpace:'pre-wrap',direction:'ltr',textAlign:'left',maxWidth:'350px',overflowX:'auto'}}>
                            {JSON.stringify(x.old_data,null,2)}
                          </pre>
                        </>}

                        {x.new_data&&<>
                          <strong>البيانات الجديدة:</strong>
                          <pre style={{whiteSpace:'pre-wrap',direction:'ltr',textAlign:'left',maxWidth:'350px',overflowX:'auto'}}>
                            {JSON.stringify(x.new_data,null,2)}
                          </pre>
                        </>}
                      </details>
                    </td>
                  </tr>)}
                </tbody>
              </table>
            </div>
        }
      </section>}

      {edit&&<div className="modal">
        <form className="card" onSubmit={saveEdit}>
          <h2>تعديل الصنف</h2>

          <label>الاسم<input required value={edit.name} onChange={e=>setEdit({...edit,name:e.target.value})}/></label>

          <label>التصنيف
            <select value={edit.category||'غير مصنف'} onChange={e=>setEdit({...edit,category:e.target.value})}>
              <option value="غير مصنف">غير مصنف</option>
              <option value="رجالي">رجالي</option>
              <option value="حريمي">حريمي</option>
              <option value="علقات ومطبوعات">علقات ومطبوعات</option>
              <option value="شنط">شنط</option>
              <option value="شنطة أحذية">شنطة أحذية</option>
            </select>
          </label>

          <label>الوحدة<input value={edit.unit} onChange={e=>setEdit({...edit,unit:e.target.value})}/></label>
          <label>الحد الأدنى<input type="number" min="0" value={edit.min_qty} onChange={e=>setEdit({...edit,min_qty:e.target.value})}/></label>

          {role==='admin'&&
            <label>الرصيد الحالي
              <input type="number" min="0" step="any" value={edit.quantity??0} onChange={e=>setEdit({...edit,quantity:e.target.value})}/>
            </label>
          }

          <button disabled={busy}>حفظ</button>
          <button type="button" className="light" onClick={()=>setEdit(null)}>إلغاء</button>
        </form>
      </div>}

      {/* نافذة اسم الموظف التي تظهر قبل تنفيذ العمليات */}
      {namePromptOpen&&
        <div
          style={{
            position:'fixed',
            inset:0,
            zIndex:9999,
            background:'rgba(0,0,0,0.65)',
            display:'flex',
            alignItems:'center',
            justifyContent:'center',
            padding:'16px'
          }}
        >
          <form
            onSubmit={confirmEmployeeName}
            style={{
              background:'#fff',
              color:'#222',
              width:'100%',
              maxWidth:'420px',
              padding:'24px',
              borderRadius:'12px',
              boxShadow:'0 10px 35px rgba(0,0,0,0.3)',
              direction:'rtl'
            }}
          >
            <h2 style={{marginTop:0}}>تأكيد اسم الموظف</h2>
            <p>اكتب اسم الموظف قبل تنفيذ العملية. سيتم تسجيل الاسم في سجل المراقبة.</p>

            <label style={{display:'block',marginBottom:'16px'}}>
              اسم الموظف
              <input
                autoFocus
                required
                value={namePromptValue}
                onChange={e=>setNamePromptValue(e.target.value)}
                placeholder="اكتب اسم الموظف"
                disabled={namePromptBusy}
                style={{
                  display:'block',
                  width:'100%',
                  boxSizing:'border-box',
                  marginTop:'8px',
                  padding:'12px',
                  fontSize:'16px'
                }}
              />
            </label>

            {error&&<p style={{color:'#dc2626'}}>{error}</p>}

            <div style={{display:'flex',gap:'10px'}}>
              <button
                type="submit"
                disabled={namePromptBusy}
                style={{flex:1}}
              >
                {namePromptBusy?'جارٍ حفظ الاسم...':'تأكيد ومتابعة'}
              </button>

              <button
                type="button"
                className="light"
                onClick={cancelNamePrompt}
                disabled={namePromptBusy}
                style={{flex:1}}
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      }
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App/>);
