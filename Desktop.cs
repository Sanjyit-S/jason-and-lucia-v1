using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Automation;
using System.Collections.Generic;
using System.Text.RegularExpressions;

public static class Desktop {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Bounds rect);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr window, IntPtr dc, int flags);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int code);
    [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr window, out int process);
    struct Bounds { public int left,top,right,bottom; }
    public static Rectangle Rect(IntPtr window) {
        Bounds b;
        if (!GetWindowRect(window, out b)) throw new Exception("Window closed.");
        return Rectangle.FromLTRB(b.left,b.top,b.right,b.bottom);
    }
    public static Bitmap Capture(IntPtr window, Rectangle area) {
        var rect = Rect(window);
        if (rect.Width * (long)rect.Height > 40000000 || !new Rectangle(Point.Empty,rect.Size).Contains(area))
            throw new Exception("Resize the source window and retry.");
        using(var image = new Bitmap(rect.Width, rect.Height, PixelFormat.Format24bppRgb)) {
            using(var graphics = Graphics.FromImage(image)) {
                var dc = graphics.GetHdc();
                try {
                    if(!PrintWindow(window, dc, 2)) throw new Exception("Window does not support capture.");
                } finally { graphics.ReleaseHdc(dc); }
            }
            return image.Clone(area, PixelFormat.Format24bppRgb);
        }
    }
    static bool Held(int key) { return GetAsyncKeyState(key) < 0; }
    static void Trigger(string kind) {
        long handle=GetForegroundWindow().ToInt64();
        if(handle!=0) Console.WriteLine("{\"event\":\""+kind+"\",\"handle\":"+handle+"}");
    }
    public static void Watch() {
        new Thread(() => {
            bool armed=false, cancelled=false;
            var clock=new System.Diagnostics.Stopwatch();
            while(true) {
                Thread.Sleep(12);
                bool ctrl=Held(17), shift=Held(16);
                if (!ctrl && !shift && !armed) { cancelled=false; continue; }
                if (!cancelled) {
                    for (int key=1;key<=254;key++) {
                        if(key==16 || key==17 || (key>=160 && key<=163)) continue;
                        if(Held(key)) { cancelled=true; break; }
                    }
                }
                if (ctrl && shift && !cancelled) {
                    if(!armed) { armed=true; clock.Restart(); }
                    if(clock.ElapsedMilliseconds>=1000) {
                        Trigger("listen");
                        cancelled=true;
                    }
                } else if(armed) {
                    if(!cancelled) Trigger("tap");
                    armed=false;
                    cancelled=ctrl||shift;
                }
            }
        }) { IsBackground=true }.Start();
    }
    static AutomationElementCollection Edits(AutomationElement root) {
        return root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Edit));
    }
    public static string BrowserInfo(IntPtr window) {
        var root=AutomationElement.FromHandle(window);
        var bar=root.FindFirst(TreeScope.Descendants,new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.ToolBar));
        if(bar==null) throw new Exception("Cannot verify browser privacy.");
        string info=bar.Current.Name;
        foreach(AutomationElement element in bar.FindAll(TreeScope.Descendants,Condition.TrueCondition)) {
            info+=" "+element.Current.Name;
            object pattern;
            if(element.TryGetCurrentPattern(ValuePattern.Pattern,out pattern)) info+=" "+((ValuePattern)pattern).Current.Value;
        }
        if(!Regex.IsMatch(info,@"\w+\.\w+")) throw new Exception("Cannot verify this browser page.");
        return info;
    }
    static readonly Dictionary<string,string> Labels=new Dictionary<string,string>{
        {"name","full name|name|your name"},{"first","first name|given name"},{"last","last name|surname|family name"},
        {"email","email|e-mail|email address|work email"},{"phone","mobile|mobile number|phone|phone number"},
        {"team","team|organization|company|company name"},{"city","city"}
    };
    static Dictionary<string,AutomationElement> Fields(IntPtr window) {
        var fields=new Dictionary<string,AutomationElement>();
        var root=AutomationElement.FromHandle(window);
        var page=root.FindFirst(TreeScope.Descendants,new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Document));
        if(page==null) throw new Exception("Open a web form first.");
        foreach(AutomationElement field in Edits(page)) {
            if(field.Current.IsPassword || field.Current.IsOffscreen || !field.Current.IsEnabled) continue;
            string name=field.Current.Name.Trim(' ','*',':').ToLowerInvariant();
            foreach(var pair in Labels) {
                if(!Regex.IsMatch(name,"^("+pair.Value+")$")) continue;
                if(fields.ContainsKey(pair.Key)) throw new Exception("Multiple matching fields. Narrow the form first.");
                fields.Add(pair.Key,field);
            }
        }
        return fields;
    }
    public static string[] Fill(IntPtr window, Dictionary<string,string> profile, bool apply) {
        var result=new List<string>();
        string browser=BrowserInfo(window);
        foreach(var pair in Fields(window)) {
            object pattern;
            if(!profile.ContainsKey(pair.Key) || !pair.Value.TryGetCurrentPattern(ValuePattern.Pattern,out pattern)) continue;
            var value=(ValuePattern)pattern;
            if(value.Current.IsReadOnly || !String.IsNullOrEmpty(value.Current.Value)) continue;
            if(apply) {
                if(GetForegroundWindow()!=window || pair.Value.Current.IsPassword || BrowserInfo(window)!=browser || !String.IsNullOrEmpty(value.Current.Value)) throw new Exception("Focus changed. Review any filled fields.");
                value.SetValue(profile[pair.Key]);
            }
            result.Add(pair.Key);
        }
        return result.ToArray();
    }
}
