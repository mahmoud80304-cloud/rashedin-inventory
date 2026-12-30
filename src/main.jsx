    {tab==='movement'&&role!=='viewer'&&<section className="card">
        <h2>تسجيل حركة مخزنية</h2>
        <form className="grid" onSubmit={doMove}>
          <label>الصنف<select required value={move.product_id} onChange={e=>setMove({...move,product_id:e.target.value})}><option value="">اختاري صنفاً</option>{items.map(x=><option key={x.id} value={x.id}>{x.name} — الرصيد {x.quantity}</option>)}</select></label>
          <label>نوع الحركة<select value={move.kind} onChange={e=>setMove({...move,kind:e.target.value})}><option value="in">وارد</option><option value="out">صرف</option><option value="adjust">تسوية إلى الرصيد الفعلي</option></select></label>
          <label>الكمية<input type="number" min="0.01" step="any" required value={move.quantity} onChange={e=>setMove({...move,quantity:e.target.value})}/></label>
          <label>ملاحظات<input value={move.note} onChange={e=>setMove({...move,note:e.target.value})}/></label>
          <button disabled={busy}>حفظ الحركة</button>
        </form>
      </section>}

      {tab==='history'&&<section className="card">
        <h2>سجل الحركات</h2>
        <div className="tablebox">
          <table>
            <thead><tr><th>التاريخ</th><th>الصنف</th><th>الحركة</th><th>الكمية</th><th>الموظف</th><th>ملاحظات</th></tr></thead>
            <tbody>{moves.map(x=><tr key={x.id}>
              <td>{new Date(x.created_at).toLocaleString('ar-EG')}</td>
              <td>{x.products?.name}</td>
              <td>{({in:'وارد',out:'صرف',adjust:'تسوية'})[x.kind]}</td>
              <td>{x.quantity}</td><td>{x.employee_name}</td><td>{x.note}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </section>}

      {edit&&<div className="modal">
        <form className="card" onSubmit={saveEdit}>
          <h2>تعديل الصنف</h2>
          <label>الاسم<input value={edit.name} onChange={e=>setEdit({...edit,name:e.target.value})}/></label>
          <label>الوحدة<input value={edit.unit} onChange={e=>setEdit({...edit,unit:e.target.value})}/></label>
          <label>الحد الأدنى<input type="number" min="0" value={edit.min_qty} onChange={e=>setEdit({...edit,min_qty:e.target.value})}/></label>
           {role==='admin'&&<label>الرصيد الحالي<input type="number" min="0" step="any" value={edit.quantity??0} onChange={e=>setEdit({...edit,quantity:e.target.value})}/></label>}
          <button disabled={busy}>حفظ</button>
          <button type="button" className="light" onClick={()=>setEdit(null)}>إلغاء</button>
        </form>
      </div>}
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App/>);

