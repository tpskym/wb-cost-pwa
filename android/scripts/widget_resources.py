"""One RemoteViews XML per provider, shared by launcher previews and real widgets.
After a layout change run scripts/render_previews.sh with a test emulator for API 28–30 PNGs.
"""
from pathlib import Path
r=Path('app/src/main/res')
names=['ads','sales','wb','ozon','trend','wb_trend','ozon_trend','rolling','wb_rolling','ozon_rolling','today','cart','combined','promotion','finance','buyouts']
colors=[('#123A31','#C9F49D'),('#33264C','#E7C5FF'),('#152E51','#B6DBFF'),('#123943','#91F0E3')]
xml='xmlns:android="http://schemas.android.com/apk/res/android"'
def drawable(name,body):
    (r/'drawable'/f'{name}.xml').write_text(body+'\n')
def shape(name,bg,radius):
    drawable(name,f'<shape {xml}><solid android:color="{bg}"/><corners android:radius="{radius}dp"/></shape>')
for i,(bg,fg) in enumerate(colors):
    shape('dash_'+str(i),bg,26)
    shape('badge_'+str(i),fg,17)
shape('metric_panel','#16FFFFFF',17)
drawable('dash_refresh',f'''<inset {xml} android:inset="5dp">
 <shape android:shape="oval"><solid android:color="#21FFFFFF"/></shape>
</inset>''')
drawable('ic_refresh',f'''<vector {xml} android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
 <path android:fillColor="#FFFFFF" android:pathData="M17.65,6.35C16.2,4.9 14.21,4 12,4C7.58,4 4,7.58 4,12S7.58,20 12,20C15.73,20 18.84,17.45 19.73,14H17.65C16.83,16.33 14.61,18 12,18C8.69,18 6,15.31 6,12S8.69,6 12,6C13.66,6 15.14,6.69 16.22,7.78L13,11H20V4Z"/>
</vector>''')
def text(id,value,w,h,size,color='#FFFFFF',align='center',extra='',bold=False):
    style='bold' if bold else 'normal'
    return f'''<TextView android:id="@+id/{id}" android:layout_width="{w}" android:layout_height="{h}" android:gravity="{align}" android:includeFontPadding="false"
 android:text="{value}" android:textColor="{color}" android:maxLines="1" android:textStyle="{style}" android:autoSizeTextType="uniform" android:autoSizeMinTextSize="7sp" android:autoSizeMaxTextSize="{size}sp" android:autoSizeStepGranularity="1sp" {extra}/>'''
def cell(j,value,label):
    if daily:
        return f'''<LinearLayout android:orientation="vertical" android:layout_width="0dp" android:layout_weight="1" android:layout_height="match_parent" android:paddingHorizontal="2dp">
 {text('c'+str(j),value,'match_parent','0dp',31 if j==1 else 19,fg,'center_horizontal|bottom','android:layout_weight="1.7"',j==1)}
 {text('n'+str(j),label,'match_parent','0dp',12,secondary,'center_horizontal|top','android:layout_weight="1"')}
</LinearLayout>'''
    primary=(j==1 and name!='finance') or (name=='promotion' and j==8)
    color=bg if primary else '#FFFFFF'
    muted=bg if primary else '#E1EBEA'
    if name=='finance' and j<=4:
        muted=colors[1 if j<=2 else 2][1]
    back=f'badge_{theme}' if primary else 'metric_panel'
    margin=0 if j==1 or (name in ('promotion','finance') and j%2) else (8 if created else 4)
    return f'''<LinearLayout android:orientation="vertical" android:layout_width="0dp" android:layout_weight="1" android:layout_height="match_parent"
 android:layout_marginStart="{margin}dp" android:paddingHorizontal="3dp" android:paddingVertical="3dp" android:gravity="center" android:background="@drawable/{back}">
 {text('c'+str(j),value,'match_parent','0dp',38 if created else 25,color,'center_horizontal|bottom','android:layout_weight="1.5" android:paddingBottom="1dp"',True)}
 {text('n'+str(j),label,'match_parent','0dp',15 if created else 12,muted,'center_horizontal|top','android:layout_weight="1" android:paddingTop="1dp"')}
</LinearLayout>'''
(r/'layout'/'widget.xml').write_text(f'''<TextView {xml} android:layout_width="match_parent" android:layout_height="match_parent" android:background="@drawable/dash_0" android:gravity="center" android:text="Мастерская" android:textColor="#FFFFFF"/>\n''')
def chart_view(name,ys,fg,prefix="",dual=False):
    # Match RemoteViews.plot. Keep the original bounds even for very short bars.
    def bar(j,value):
        if daily:
            x=8
            y=34-28*value/max(ys)
            dot=f'M{x-5},{y:.3f} a5,5 0 1,0 10,0 a5,5 0 1,0 -10,0 Z'
            style=f'android:fillColor="{bg}" android:strokeColor="{fg}" android:strokeWidth="2"' if j==6 else f'android:fillColor="{fg}"'
            return (f'<path android:fillColor="{fg}" android:fillAlpha="0.18" android:pathData="M{x-5},{y:.3f} h10 V37 q0,2 -2,2 h-6 q-2,0 -2,-2 Z"/>'
                    f'<path {style} android:pathData="{dot}"/>')
        h=max(1,36*value/max(ys))
        radius=min(10,h/2)
        top=38-h+radius
        bottom=38-radius
        x=14+j*48
        path=(f'M{x},{top:.3f} a10,{radius:.3f} 0 0,1 20,0 V{bottom:.3f} '
              f'a10,{radius:.3f} 0 0,1 -20,0 Z')
        return f'<path android:fillColor="{fg}" android:fillAlpha="{1 if j==6 else 0.72}" android:pathData="{path}"/>'
    if daily:
        cols=[]
        for j,v in enumerate(ys):
            key=f'sample_{name}_{j}'
            drawable(key,f'<vector {xml} android:width="16dp" android:height="40dp" android:viewportWidth="16" android:viewportHeight="40">{bar(j,v)}</vector>')
            cols.append(f'<ImageView android:id="@+id/stem{j}" android:layout_width="0dp" android:layout_weight="1" android:layout_height="match_parent" android:src="@drawable/{key}" android:scaleType="fitCenter" android:importantForAccessibility="no"/>')
        middle='<LinearLayout android:layout_width="match_parent" android:layout_height="0dp" android:layout_weight="0.76">'+''.join(cols)+'</LinearLayout>'
    else:
        bars=''.join(bar(j,v) for j,v in enumerate(ys))
        drawable('sample_'+name,f'<vector {xml} android:width="336dp" android:height="40dp" android:viewportWidth="336" android:viewportHeight="40">{bars}</vector>')
        middle=f'<ImageView android:id="@+id/{prefix}graph" android:layout_width="match_parent" android:layout_height="0dp" android:layout_weight="0.76" android:src="@drawable/sample_{name}" android:scaleType="fitXY" android:importantForAccessibility="no"/>'
    def line(kind,labels,size,bold):
        cells=''.join(text(prefix+kind+str(j),str(label).replace('.',',') if bold else label,'0dp','match_parent',size,fg if j==6 else '#FFFFFF' if bold else '#DBE6E5','center','android:layout_weight="1"',bold) for j,label in enumerate(labels))
        return f'<LinearLayout android:layout_width="match_parent" android:layout_height="{15 if dual else 17}dp">{cells}</LinearLayout>'
    return line('amount',ys,14,True)+middle+line('date',[f'{d}.12' for d in range(14,21)],11,False)

cart_values=[22,30,17,26,34,21,32]
cart_color='#89E8E1'
for i,name in enumerate(names):
    created=i==10
    chart=4<=i<=9
    part=0 if i>=11 else (i-1)%3 if i else 2
    theme=3 if not i or name in ('cart','promotion') else part
    bg,fg=colors[theme]
    daily=4<=i<=6 or name=='buyouts'
    if daily:
        bg,fg,secondary=('#EDF2FF','#48649B','#52688A') if name=='buyouts' else ('#E6F5ED','#246850','#476D60')
        shape('dash_'+name,bg,28)
    title='Реклама сегодня'  if not i else 'Заказы сегодня' if created else 'Среднее за 5 дней' if i>=7 else 'Заказы по дням' if chart else 'Заказы'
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
            return f'''<LinearLayout android:layout_width="match_parent" android:layout_height="21dp" android:gravity="center_vertical" android:paddingHorizontal="5dp">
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
        summary+=f'''<LinearLayout android:layout_width="match_parent" android:layout_height="36dp" android:layout_marginTop="5dp" android:paddingHorizontal="13dp" android:background="@drawable/badge_{theme}">
 {text('n7','Итого после налога','0dp','match_parent',14,bg,'start|center_vertical','android:layout_weight="1"',True)}
 {text('c7','2 488,80 ₽','0dp','match_parent',21,bg,'end|center_vertical','android:layout_weight="1" android:paddingStart="6dp"',True)}
</LinearLayout>'''
    layout=f'''<LinearLayout {xml} android:id="@+id/card" android:layout_width="match_parent" android:layout_height="match_parent"
 android:paddingHorizontal="12dp" android:paddingVertical="4dp" android:background="@drawable/dash_{theme}" android:orientation="vertical">
 <LinearLayout android:layout_width="match_parent" android:layout_height="48dp" android:gravity="center_vertical">
  {text('title',title,'0dp','match_parent',18,'#FFFFFF','start|center_vertical','android:layout_weight="1" android:paddingStart="4dp" android:paddingEnd="4dp"',True)}
  {text('market',market,'76dp' if market=='WB + Ozon' else '52dp','26dp',12,fg,'center','android:paddingHorizontal="4dp" android:layout_marginEnd="3dp"',True)}
  <ProgressBar android:id="@+id/loading" android:visibility="gone" android:layout_width="48dp" android:layout_height="48dp" android:padding="11dp" android:indeterminate="true" android:indeterminateTint="#FFFFFF" android:background="@drawable/dash_refresh" android:contentDescription="Обновление данных"/>
  <ImageView android:id="@+id/refresh" android:layout_width="48dp" android:layout_height="48dp" android:padding="11dp" android:scaleType="fitCenter" android:background="@drawable/dash_refresh" android:src="@drawable/ic_refresh" android:contentDescription="Обновить"/>
 </LinearLayout>
 {graph}
{summary}
 <LinearLayout android:layout_width="match_parent" android:layout_height="29dp" android:gravity="center_vertical" android:paddingHorizontal="5dp">
  {text('fresh','Сегодня предварительно · 17:27' if name=='buyouts' else 'Обновлено в 17:27 МСК','0dp','match_parent',12,'#D2E3DE','start|center_vertical','android:layout_weight="1"')}
  {text('link',link+'  ›','90dp','match_parent',13,fg,'end|center_vertical','',True)}
 </LinearLayout>
</LinearLayout>\n'''
    if daily:
        layout=(layout.replace('@drawable/dash_'+str(theme)+'"', '@drawable/dash_'+name+'"')
                .replace('#FFFFFF',fg).replace('#DBE6E5',secondary).replace('#D2E3DE',secondary)
                .replace('android:src="@drawable/ic_refresh"',f'android:src="@drawable/ic_refresh" android:tint="{fg}"')
                .replace('android:background="@drawable/dash_refresh"', ''))
    (r/'layout'/f'preview_{name}.xml').write_text(layout)

(r/'xml'/'widget_buyouts.xml').write_text((r/'xml'/'widget_trend.xml').read_text().replace('preview_trend','preview_buyouts'))

# Month widgets share the real layout with their picker previews.
def month_widget(name,title,end,values,balance,theme):
    bg,fg=colors[theme]
    def rub(n):
        return f'{n:,.0f}'.replace(',',' ')+' ₽'
    def row(j,date,net,running,loss=False):
        head=j<0
        color='#C7DAD8' if head else '#FFFFFF'
        height='20dp' if head else '0dp'
        style='' if head else 'android:layout_weight="1"'
        if j==6:style+=' android:background="@drawable/metric_panel"'
        size=12 if head else 15
        extra='android:layout_weight="1" android:paddingStart="9dp"'
        suffix='Head' if head else str(j)
        return f'''<LinearLayout android:id="@+id/monthRow{suffix}" android:layout_width="match_parent" android:layout_height="{height}" {style} android:paddingHorizontal="10dp">
 {text('monthDay'+suffix,date,'42dp','match_parent',size,color,'start|center_vertical')}
 {text('monthNet'+suffix,net,'0dp','match_parent',size,'#FFB9AD' if loss else color,'end|center_vertical',extra,not head)}
 {text('monthRun'+suffix,running,'0dp','match_parent',size,color if head else fg,'end|center_vertical',extra,not head)}
</LinearLayout>'''
    header=(r/'layout'/'preview_finance.xml').read_text().split('</LinearLayout>',1)[0]+'</LinearLayout>'
    header=header.replace('Финансы за вчера',title).replace('dash_0',f'dash_{theme}').replace(colors[0][1],fg)
    hero=f'''<LinearLayout android:layout_width="match_parent" android:layout_height="40dp" android:paddingHorizontal="12dp" android:background="@drawable/badge_{theme}">
 {text('monthCoverage','Итого за месяц' if name.endswith('previous') else 'Итого по 21.12','0dp','match_parent',13,bg,'start|center_vertical','android:layout_weight="1"',True)}
 {text('monthTotal',rub(balance+sum(values)),'0dp','match_parent',23,bg,'end|center_vertical','android:layout_weight="1.25"',True)}
</LinearLayout>'''
    rows=row(-1,'День','За день','С начала месяца')
    for j,value in enumerate(values):
        balance+=value
        rows+=row(j,str(end-6+j),rub(value),rub(balance),value<0)
    def arrow(id,mark,label,enabled):
        return text(id,mark,'48dp','match_parent',27,fg if enabled else '#76A09B','center',
            f'android:contentDescription="{label}" android:background="@drawable/dash_refresh"')
    footer=f'''<LinearLayout android:layout_width="match_parent" android:layout_height="48dp" android:gravity="center_vertical">
 {text('fresh','Обновлено в 17:27 МСК','0dp','match_parent',12,'#D2E3DE','start|center_vertical','android:layout_weight="1" android:paddingStart="4dp"')}
 {arrow('monthOlder','‹','Предыдущие дни',True)}
 {text('monthPage',str((end+6)//7)+' / '+str((end+6)//7),'36dp','match_parent',12,fg,'center','',True)}
 {arrow('monthNewer','›','Следующие дни',False)}
</LinearLayout>
</LinearLayout>'''
    (r/'layout'/f'preview_{name}.xml').write_text(header+'\n'+hero+'\n'+rows+'\n'+footer+'\n')
    provider=(r/'xml'/'widget_finance.xml').read_text().replace('preview_finance','preview_'+name).replace('240dp','288dp')
    (r/'xml'/f'widget_{name}.xml').write_text(provider)
month_widget('finance_current','Декабрь 2026',21,[465,720,-126,940,380,1250,875],8210,0)
month_widget('finance_previous','Ноябрь 2026',30,[910,645,0,1230,465,-180,1120],13150,3)
