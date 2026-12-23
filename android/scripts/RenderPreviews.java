package test.local.previews;
import android.app.Activity;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;
import android.content.res.Configuration;
import android.content.Context;
import android.graphics.*;
import java.io.*;

// Render the exact preview RemoteViews at a fixed 2x density for legacy launchers.
public class RenderPreviews extends Activity {
 public void onCreate(Bundle b) {
  super.onCreate(b);
  Configuration cfg=new Configuration(getResources().getConfiguration());
  cfg.densityDpi=320;
  cfg.fontScale=1f;
  Context ctx=createConfigurationContext(cfg);
  try {
   for(String name:getIntent().getStringExtra("names").split(",")){
    int id=getResources().getIdentifier("preview_"+name,"layout",getPackageName());
    View view=new RemoteViews(getPackageName(),id).apply(ctx,null);
    boolean chart=name.contains("trend")||name.contains("rolling")||name.equals("cart")||name.equals("buyouts");
    for(int width:new int[]{376,260}){
     int w=width*2,h=2*(name.startsWith("finance_")?(width==260?288:356):name.equals("promotion")?(width==260?268:328):(name.equals("combined")||name.equals("finance"))?(width==260?240:304):width==260?(chart?200:124):(chart?252:180));
     view.measure(View.MeasureSpec.makeMeasureSpec(w,View.MeasureSpec.EXACTLY),View.MeasureSpec.makeMeasureSpec(h,View.MeasureSpec.EXACTLY));
     view.layout(0,0,w,h);
     Bitmap out=Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888);
     view.draw(new Canvas(out));
     try(FileOutputStream s=openFileOutput((width==260?"small_":"preview_")+name+".png",0)){
      out.compress(Bitmap.CompressFormat.PNG,100,s);
     }
    }
   }
   openFileOutput("done",0).close();
  } catch(Exception e){throw new RuntimeException(e);}
  finish();
 }
}
