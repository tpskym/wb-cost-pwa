"""One RemoteViews XML per provider, shared by launcher previews and real widgets.
After a layout change run scripts/render_previews.sh with a test emulator for API 28–30 PNGs.
"""
from pathlib import Path
r=Path('app/src/main/res')
names=['ads','sales','wb','ozon','trend','wb_trend','ozon_trend','rolling','wb_rolling','ozon_rolling','today','cart','combined','promotion','finance','buyouts']
colors=[('#E6F5ED','#246850'),('#F1EAFE','#684796'),('#EDF2FF','#48649B'),('#DEF4F2','#156560'),('#FFF2DC','#79521E')]
xml='xmlns:android="http://schemas.android.com/apk/res/android"'
def drawable(name,body):
    (r/'drawable'/f'{name}.xml').write_text(body+'\n')
def shape(name,bg,radius):
    drawable(name,f'<shape {xml}><solid android:color="{bg}"/><corners android:radius="{radius}dp"/></shape>')
for i,(bg,fg) in enumerate(colors):
    shape('dash_'+str(i),bg,28)
    shape('badge_'+str(i),fg,17)
shape('badge_loss','#953B42',17)
shape('metric_panel','#90FFFFFF',16)
drawable('dash_refresh',f'''<inset {xml} android:inset="5dp">
 <shape android:shape="oval"><solid android:color="#77FFFFFF"/></shape>
</inset>''')
drawable('ic_refresh',f'''<vector {xml} android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
 <path android:fillColor="#FFFFFF" android:pathData="M17.65,6.35C16.2,4.9 14.21,4 12,4C7.58,4 4,7.58 4,12S7.58,20 12,20C15.73,20 18.84,17.45 19.73,14H17.65C16.83,16.33 14.61,18 12,18C8.69,18 6,15.31 6,12S8.69,6 12,6C13.66,6 15.14,6.69 16.22,7.78L13,11H20V4Z"/>
</vector>''')
def text(id,value,w,h,size,color='#FFFFFF',align='center',extra='',bold=False):
    style='bold' if bold else 'normal'
    return f'''<TextView android:id="@+id/{id}" android:layout_width="{w}" android:layout_height="{h}" android:gravity="{align}" android:includeFontPadding="false"
 android:text="{value}" android:textColor="{color}" android:maxLines="1" android:textStyle="{style}" android:autoSizeTextType="uniform" android:autoSizeMinTextSize="7sp" android:autoSizeMaxTextSize="{size}sp" android:autoSizeStepGranularity="1sp" {extra}/>'''
def cell(j,value,label):
    if name not in ("promotion","finance"):
        return f'''<LinearLayout android:orientation="vertical" android:layout_width="0dp" android:layout_weight="1" android:layout_height="match_parent" android:paddingHorizontal="2dp">
 {text('c'+str(j),value,'match_parent','0dp',(36 if created else 31) if j==1 else (25 if created else 19),fg,'center_horizontal|bottom','android:layout_weight="1.7"',j==1)}
 {text('n'+str(j),label,'match_parent','0dp',15 if created else 12,secondary,'center_horizontal|top','android:layout_weight="1"')}
</LinearLayout>'''
    primary=name=='promotion' and j in (1,8)
    color=bg if primary else '#FFFFFF'
    muted=bg if primary else '#E1EBEA'
    if name=='finance' and j<=4:
        muted=colors[1 if j<=2 else 2][1]
    back=f'badge_{theme}' if primary else 'metric_panel'
    margin=0 if j%2 else 4
    return f'''<LinearLayout android:orientation="vertical" android:layout_width="0dp" android:layout_weight="1" android:layout_height="match_parent"
 android:layout_marginStart="{margin}dp" android:paddingHorizontal="3dp" android:paddingVertical="3dp" android:gravity="center" android:background="@drawable/{back}">
 {text('c'+str(j),value,'match_parent','0dp',25,color,'center_horizontal|bottom','android:layout_weight="1.5" android:paddingBottom="1dp"',True)}
 {text('n'+str(j),label,'match_parent','0dp',12,muted,'center_horizontal|top','android:layout_weight="1" android:paddingTop="1dp"')}
</LinearLayout>'''
(r/'layout'/'widget.xml').write_text(f'''<TextView {xml} android:layout_width="match_parent" android:layout_height="match_parent" android:background="@drawable/dash_0" android:gravity="center" android:text="Мастерская" android:textColor="#246850"/>\n''')
def chart_view(name,ys,fg,prefix="",dual=False):
    # Match RemoteViews.plot. Keep the original bounds even for very short bars.
    def bar(j,value):
        x=8
        y=34-28*value/max(ys)
        dot=f'M{x-5},{y:.3f} a5,5 0 1,0 10,0 a5,5 0 1,0 -10,0 Z'
        style=f'android:fillColor="{bg}" android:strokeColor="{fg}" android:strokeWidth="2"' if j==6 else f'android:fillColor="{fg}"'
        return (f'<path android:fillColor="{fg}" android:fillAlpha="0.18" android:pathData="M{x-5},{y:.3f} h10 V37 q0,2 -2,2 h-6 q-2,0 -2,-2 Z"/>'
                f'<path {style} android:pathData="{dot}"/>')
    cols=[]
    for j,v in enumerate(ys):
        key=f'sample_{name}_{j}'
        drawable(key,f'<vector {xml} android:width="16dp" android:height="40dp" android:viewportWidth="16" android:viewportHeight="40">{bar(j,v)}</vector>')
        cols.append(f'<ImageView android:id="@+id/{prefix}stem{j}" android:layout_width="0dp" android:layout_weight="1" android:layout_height="match_parent" android:src="@drawable/{key}" android:scaleType="fitCenter" android:importantForAccessibility="no"/>')
    middle='<LinearLayout android:layout_width="match_parent" android:layout_height="0dp" android:layout_weight="0.76">'+''.join(cols)+'</LinearLayout>'
    def line(kind,labels,size,bold):
        cells=''.join(text(prefix+kind+str(j),str(label).replace('.',',') if bold else label,'0dp','match_parent',size,fg if j==6 else '#FFFFFF' if bold else '#DBE6E5','center','android:layout_weight="1"',bold) for j,label in enumerate(labels))
        return f'<LinearLayout android:layout_width="match_parent" android:layout_height="{15 if dual else 17}dp">{cells}</LinearLayout>'
    return line('amount',ys,14,True)+middle+line('date',[f'{d}.12' for d in range(14,21)],11,False)

cart_values=[22,30,17,26,34,21,32]
cart_color='#156560'
for i,name in enumerate(names):
    created=i==10
    chart=4<=i<=9
    part=0 if i>=11 else (i-1)%3 if i else 2
    theme=2 if name=='ads' else 1 if name=='promotion' else 4 if name=='finance' else 3 if name=='cart' else 2 if name=='buyouts' else 0
    bg,fg=colors[theme]
    daily=4<=i<=6 or name=='buyouts'
    if daily:
        secondary='#52688A' if name=='buyouts' else '#476D60'
        shape('dash_'+name,bg,28)
    else:secondary=fg
    title='Реклама сегодня' if not i else 'Заказы сегодня' if created else 'Среднее за 5 дней' if i>=7 else 'Заказы по дням' if chart else 'Заказы'
    market=['WB + Ozon','WB','Ozon'][part]
    labels=['Показы','Корзина','Заказы','Варианты','ДРР'] if not i else ['Всего','WB','Ozon'] if created else ['Сегодня','Место','В день','Всего','Ср. 5 дн.']
    values=['1 284','35','9','3','8,4%'] if not i else ['5','1','4'] if created else [['9','3/48','4,8','230','6,2'],['3','5/48','1,6','77','2,2'],['6','4/48','3,2','153','4,0']][part]
    graph=''
    if chart:
        ys=([[7,10,4,6,7,5,9],[2,4,2,3,1,2,3],[5,6,2,3,6,3,6]] if i<7 else
            [[5.4,6.2,6,6,6.8,6.4,6.2],[1.6,2.2,2.2,2.4,2.4,2.4,2.2],[3.8,4,3.8,3.6,4.4,4,4]])[part]
        graph=chart_view(name,ys,fg)
    if name=='buyouts':
        title='Выкупы по дням'
        labels=['Сегодня','Место','В день','Всего','Ср. 5 дн.']
        values=['8','2/7','5,57','39','5,8']
        graph=chart_view(name,[4,6,3,9,5,4,8],fg)
    if name=='cart':
        title='В корзину по дням'
        labels=['Сегодня','Вчера','В день','За 7 дн.','Пик']
        values=['32','21','26','182','34']
        graph=chart_view(name,cart_values,cart_color)
    if name=='combined':
        title='Заказы и корзина'
        def series(key,caption,ys,color):
            return f'''<LinearLayout android:layout_width="match_parent" android:layout_height="21dp" android:gravity="center_vertical" android:paddingHorizontal="2dp">
 {text(key+'Label',caption,'0dp','match_parent',14,color,'start|center_vertical','android:layout_weight="1"',True)}
 {text(key+'Sum',str(sum(ys))+' за 7 дней','102dp','match_parent',12,'#E1EBEA','end|center_vertical')}
</LinearLayout>'''+chart_view(name+'_'+key,ys,color,key,True)
        graph=series('orders','Заказы',[7,10,4,6,7,5,9],fg)+series('cart','Добавили в корзину',cart_values,cart_color)
    link='К выкупам' if name=='buyouts' else 'За неделю' if i>=11 else 'К заказам' if created else 'К рекламе' if not i else 'К продажам'
    summary='' if name=='combined' else f''' <LinearLayout android:layout_width="match_parent" android:layout_height="0dp" android:layout_weight="1">
  {''.join(cell(j,v,n) for j,(v,n) in enumerate(zip(values,labels),1))}
 </LinearLayout>'''
    if name=='finance':
        title,link='Финансы за вчера','К отчёту'
        metrics=[('2 180 ₽','WB · Начислено'),('654,30 ₽','WB · Удержано'),
                 ('3 600 ₽','Ozon · Начислено'),('1 120 ₽','Ozon · Удержано'),
                 ('1 290,50 ₽','Себестоимость выкупов'),('226,40 ₽','Налог 4% с выкупов')]
    if name=='promotion':
        title,market,link='Продвижение сегодня','Ozon','К рекламе'
        metrics=[('1 284','Показы'),('89','Клики'),('420,50 ₽','Расход с НДС'),('4 200 ₽','Продажи из рекламы'),
                 ('35','Добавили в корзину'),('9','Заказы из рекламы'),('3','Заказы других вариантов'),('8,41%','ДРР')]
    if name in ('finance','promotion'):
        summary=''
        for start in range(0,len(metrics),2):
            margin=5 if start else 0
            summary+=f'<LinearLayout android:layout_width="match_parent" android:layout_height="0dp" android:layout_weight="1" android:layout_marginTop="{margin}dp">'
            summary+=''.join(cell(j+1,*metrics[j]) for j in range(start,min(start+2,len(metrics))))+'</LinearLayout>'
    if name=='finance':
        summary+=f'''<LinearLayout android:layout_width="match_parent" android:layout_height="36dp" android:layout_marginTop="5dp" android:paddingHorizontal="13dp" android:id="@+id/financeTotal" android:background="@drawable/badge_{theme}">
 {text('n7','Итого после налога','0dp','match_parent',14,bg,'start|center_vertical','android:layout_weight="1"',True)}
 {text('c7','2 488,80 ₽','0dp','match_parent',21,bg,'end|center_vertical','android:layout_weight="1" android:paddingStart="6dp"',True)}
</LinearLayout>'''
    if name=='ads':
        # Two compact pairs and one primary metric, preserving the existing RemoteViews IDs.
        def ad_pair(first):
            rows=''
            for j in (first,first+1):
                rows+=f'''<LinearLayout android:layout_width="match_parent" android:layout_height="0dp" android:layout_weight="1">
 {text('n'+str(j),labels[j-1],'0dp','match_parent',12,'#40577E','start|center_vertical','android:layout_weight="1.25"')}
 {text('c'+str(j),values[j-1],'0dp','match_parent',16,fg,'end|center_vertical','android:layout_weight="1" android:paddingStart="2dp"',True)}
</LinearLayout>'''
            return f'''<LinearLayout android:orientation="vertical" android:layout_width="0dp" android:layout_weight="1" android:layout_height="match_parent"
 android:layout_marginEnd="4dp" android:paddingHorizontal="6dp" android:paddingVertical="3dp" android:background="@drawable/metric_panel">{rows}</LinearLayout>'''
        summary=f'''<LinearLayout android:layout_width="match_parent" android:layout_height="0dp" android:layout_weight="1">
 {ad_pair(1)}{ad_pair(3)}
 <LinearLayout android:orientation="vertical" android:layout_width="0dp" android:layout_weight="0.68" android:layout_height="match_parent" android:padding="4dp" android:background="@drawable/badge_2">
  {text('n5',labels[4],'match_parent','0dp',12,bg,'center_horizontal|bottom','android:layout_weight="1"',True)}
  {text('c5',values[4],'match_parent','0dp',21,bg,'center_horizontal|top','android:layout_weight="1.4"',True)}
 </LinearLayout>
</LinearLayout>'''
    layout=f'''<LinearLayout {xml} android:id="@+id/card" android:layout_width="match_parent" android:layout_height="match_parent"
 android:paddingHorizontal="16dp" android:paddingTop="6dp" android:paddingBottom="8dp" android:background="@drawable/dash_{theme}" android:orientation="vertical">
 <LinearLayout android:layout_width="match_parent" android:layout_height="48dp" android:gravity="center_vertical">
  {text('title',title,'0dp','match_parent',18,'#FFFFFF','start|center_vertical','android:layout_weight="1" android:paddingStart="4dp" android:paddingEnd="4dp"',True)}
  {text('market',market,'76dp' if market=='WB + Ozon' else '52dp','26dp',12,fg,'center','android:paddingHorizontal="4dp" android:layout_marginEnd="3dp"',True)}
  <ProgressBar android:id="@+id/loading" android:visibility="gone" android:layout_width="48dp" android:layout_height="48dp" android:padding="11dp" android:indeterminate="true" android:indeterminateTint="#FFFFFF" android:background="@drawable/dash_refresh" android:contentDescription="Обновление данных"/>
  <ImageView android:id="@+id/refresh" android:layout_width="48dp" android:layout_height="48dp" android:padding="11dp" android:scaleType="fitCenter" android:background="@drawable/dash_refresh" android:src="@drawable/ic_refresh" android:contentDescription="Обновить"/>
 </LinearLayout>
 {graph}
{summary}
 <LinearLayout android:layout_width="match_parent" android:layout_height="26dp" android:gravity="center_vertical" android:paddingHorizontal="2dp">
  {text('fresh','Сегодня предварительно · 17:27' if name=='buyouts' else 'Обновлено в 17:27 МСК','0dp','match_parent',12,'#D2E3DE','start|center_vertical','android:layout_weight="1"')}
  {text('link',link+'  ›','90dp','match_parent',13,fg,'end|center_vertical','',True)}
 </LinearLayout>
</LinearLayout>\n'''
    if not daily:
        layout=(layout.replace('#FFFFFF',fg).replace('#E1EBEA',fg).replace('#DBE6E5',fg).replace('#D2E3DE',fg)
                .replace('android:src="@drawable/ic_refresh"',f'android:src="@drawable/ic_refresh" android:tint="{fg}"'))
    else:
        layout=(layout.replace('@drawable/dash_'+str(theme)+'"', '@drawable/dash_'+name+'"')
                .replace('#FFFFFF',fg).replace('#DBE6E5',secondary).replace('#D2E3DE',secondary)
                .replace('android:src="@drawable/ic_refresh"',f'android:src="@drawable/ic_refresh" android:tint="{fg}"')
                .replace('android:background="@drawable/dash_refresh"', ''))
    if name=='ads':
        layout=layout.replace('android:paddingHorizontal="16dp" android:paddingTop="6dp" android:paddingBottom="8dp"',
                              'android:paddingHorizontal="10dp" android:paddingTop="2dp" android:paddingBottom="4dp"')
    (r/'layout'/f'preview_{name}.xml').write_text(layout)

(r/'xml'/'widget_buyouts.xml').write_text((r/'xml'/'widget_trend.xml').read_text().replace('preview_trend','preview_buyouts'))

# Month widgets share the real layout with their picker previews.
def month_widget(name,title,end,values,balance,theme):
    bg,fg=colors[theme]
    def rub(n):
        return f'{n:,.0f}'.replace(',',' ')+' ₽'
    totals=[]
    for n in values: totals.append((totals[-1] if totals else balance)+n)
    def row(j,date,net,running):
        head=j<0
        height='20dp' if head else '0dp'
        style='' if head else 'android:layout_weight="1"'
        suffix='Head' if head else str(j)
        def amount(key,value,series,ink):
            extra='android:layout_weight="1" android:layout_marginHorizontal="5dp"'
            if head:return text(key+suffix,value,'0dp','match_parent',12,fg,'end|center_vertical',extra)
            length=round(1000*abs(value)/max(1,max(map(abs,series))))
            split='visible' if min(series)<0 else 'gone'
            def bar(loss):
                shade='#A46B86' if loss else ink
                visibility=split if loss else 'visible'
                id=key+('Loss' if loss else 'Bar')+suffix
                return f'''<ProgressBar android:id="@+id/{id}" style="?android:attr/progressBarStyleHorizontal"
 android:layout_width="0dp" android:layout_weight="1" android:rotation="{180 if loss else 0}" android:layout_height="4dp" android:importantForAccessibility="no"
 android:visibility="{visibility}" android:max="1000" android:progress="{length if loss==(value<0) else 0}" android:progressDrawable="@drawable/dash_money"
 android:progressTint="{shade}" android:progressBackgroundTint="#D7E2F8"/>'''
            return f'''<LinearLayout android:orientation="vertical" android:layout_width="0dp" android:layout_height="match_parent" {extra} android:paddingBottom="1dp">
 {text(key+suffix,rub(value),'match_parent','0dp',15,'#874E69' if value<0 else fg,'end|center_vertical','android:layout_weight="1"',True)}
 <LinearLayout android:layout_width="match_parent" android:layout_height="5dp" android:gravity="center_vertical" android:layoutDirection="ltr">
 {bar(True)}
 <TextView android:id="@+id/{key}Axis{suffix}" android:layout_width="1dp" android:layout_height="match_parent" android:background="#7B8FB9" android:visibility="{split}" android:importantForAccessibility="no"/>
 {bar(False)}
 </LinearLayout>
</LinearLayout>'''
        return f'''<LinearLayout android:id="@+id/monthRow{suffix}" android:layout_width="match_parent" android:layout_height="{height}" {style} android:paddingHorizontal="6dp">
 {text('monthDay'+suffix,date,'38dp','match_parent',12 if head else 15,fg,'start|center_vertical')}
 {amount('monthNet',net,values,'#6487CC')}
 {amount('monthRun',running,totals,'#48649B')}
</LinearLayout>'''
    drawable('dash_money',f'''<layer-list {xml}>
 <item android:id="@android:id/background"><shape><solid android:color="#D7E2F8"/><corners android:radius="2dp"/></shape></item>
 <item android:id="@android:id/progress"><scale android:scaleWidth="100%" android:scaleGravity="start"><shape><solid android:color="#48649B"/><corners android:radius="2dp"/></shape></scale></item>
</layer-list>''')
    header=(r/'layout'/'preview_finance.xml').read_text().split('</LinearLayout>',1)[0]+'</LinearLayout>'
    header=header.replace('Финансы за вчера',title).replace('dash_4','dash_'+str(theme)).replace(colors[4][1],fg)
    drawable('badge_month_loss',f'<shape {xml}><solid android:color="#F3DFEA"/><corners android:radius="17dp"/></shape>')
    badge='badge_month_loss' if totals[-1]<0 else f'badge_{theme}'
    total_ink='#703F59' if totals[-1]<0 else bg
    hero=f'''<LinearLayout android:layout_width="match_parent" android:layout_height="40dp" android:paddingHorizontal="12dp" android:id="@+id/financeTotal" android:background="@drawable/{badge}">
 {text('monthCoverage','Итого за месяц' if name.endswith('previous') else 'Итого по 21.12','0dp','match_parent',13,total_ink,'start|center_vertical','android:layout_weight="1"',True)}
 {text('monthTotal',rub(balance+sum(values)),'0dp','match_parent',23,total_ink,'end|center_vertical','android:layout_weight="1.25"',True)}
</LinearLayout>'''
    rows=row(-1,'День','За день','С начала месяца')
    for j,value in enumerate(values):
        rows+=row(j,str(end-6+j),value,totals[j])
    def arrow(id,mark,label,enabled):
        return text(id,mark,'48dp','match_parent',27,fg if enabled else '#8092B6','center',
            f'android:contentDescription="{label}" android:background="@drawable/dash_refresh"')
    footer=f'''<LinearLayout android:layout_width="match_parent" android:layout_height="48dp" android:gravity="center_vertical">
 {text('fresh','Обновлено в 17:27 МСК','0dp','match_parent',12,fg,'start|center_vertical','android:layout_weight="1" android:paddingStart="4dp"')}
 {arrow('monthOlder','‹','Предыдущие дни',True)}
 {text('monthPage',str((end+6)//7)+' / '+str((end+6)//7),'36dp','match_parent',12,fg,'center','',True)}
 {arrow('monthNewer','›','Следующие дни',False)}
</LinearLayout>
</LinearLayout>'''
    (r/'layout'/f'preview_{name}.xml').write_text(header+'\n'+hero+'\n'+rows+'\n'+footer+'\n')
    provider=(r/'xml'/'widget_finance.xml').read_text().replace('preview_finance','preview_'+name).replace('240dp','288dp')
    (r/'xml'/f'widget_{name}.xml').write_text(provider)
month_widget('finance_current','Декабрь 2026',21,[465,720,-126,940,380,1250,875],-5140,2)
month_widget('finance_previous','Ноябрь 2026',30,[910,645,0,1230,465,-180,1120],13150,2)
