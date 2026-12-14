import React from 'react';
import { BookOpen, CheckCircle2, FileText, ShieldCheck, Smartphone } from 'lucide-react';

interface UserGuidePanelProps {
  audience: 'parent' | 'admin';
}

export const UserGuidePanel: React.FC<UserGuidePanelProps> = ({ audience }) => {
  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-navy-900 text-gold-400">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-navy-900 dark:text-white">
              {audience === 'parent' ? 'دليل استخدام ولي الأمر — منصة الغد الأمثل' : 'دليل استخدام الإدارة المدرسية والنشر'}
            </h2>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              معاً نحو مستقبل تعليمي أفضل
            </p>
          </div>
        </div>

        {audience === 'parent' ? (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="gold-note-box p-4 space-y-2">
              <h3 className="font-bold text-sm text-navy-900 dark:text-gold-300">1. الدخول الفوري بدون إذن أو كلمة مرور</h3>
              <p className="text-xs leading-relaxed">
                يدخل ولي الأمر والطالب مباشرة بكتابة اسم الطالب الثلاثي واختيار الصف والشعبة دون الحاجة لكلمة مرور أو بريد إلكتروني أو إضافة مسبقة من المدير، مع عزل تام لبيانات كل طالب.
              </p>
            </div>
            <div className="gold-note-box p-4 space-y-2">
              <h3 className="font-bold text-sm text-navy-900 dark:text-gold-300">2. تقديم طلب إجازة</h3>
              <p className="text-xs leading-relaxed">
                من مربع «طلب إجازة» اختر نوع الإجازة، اكتب السبب، حدد تاريخ البداية والنهاية، ويمكنك إرفاق صورة التقرير الطبي أو ملف PDF. ستصلك حالة الطلب فوراً.
              </p>
            </div>
            <div className="gold-note-box p-4 space-y-2">
              <h3 className="font-bold text-sm text-navy-900 dark:text-gold-300">3. متابعة الغيابات والسلوكيات</h3>
              <p className="text-xs leading-relaxed">
                يعرض قسم «الغيابات والحضور» نسبة المواظبة وأيام الغياب بعذر أو بدون عذر مع إمكانية تبرير الغياب بطلب إجازة، بينما يوثق قسم «سلوكيات الطالب» الاستدعاءات وقرارات الفصل.
              </p>
            </div>
            <div className="gold-note-box p-4 space-y-2">
              <h3 className="font-bold text-sm text-navy-900 dark:text-gold-300">4. الإشعارات الفورية والتثبيت</h3>
              <p className="text-xs leading-relaxed">
                فعّل إشعارات المتصفح من تبويب «الإشعارات» لاستلام التنبيهات لحظياً. يمكنك أيضاً تثبيت التطبيق على شاشة هاتفك (Android أو iPhone) للعمل كتطبيق مستقل.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid gap-4 md:grid-cols-3">
              <div className="gold-note-box p-4 space-y-2">
                <div className="flex items-center gap-2 text-navy-900 dark:text-gold-300 font-bold text-sm">
                  <ShieldCheck className="h-4 w-4" />
                  <span>صلاحيات الرئيس وموافقة الإدارة (حسابان فقط)</span>
                </div>
                <p className="text-xs leading-relaxed">
                  <strong>الرئيس (أول حساب):</strong> صاحب جميع المسؤوليات والصلاحيات الكاملة، وهو الوحيد المخوّل بالموافقة على دخول حسابات الإدارة بحد أقصى <strong>حسابان اثنان فقط</strong>، مع إمكانية حذف أو تعديل أي حساب أو سجل.
                </p>
              </div>
              <div className="gold-note-box p-4 space-y-2">
                <div className="flex items-center gap-2 text-navy-900 dark:text-gold-300 font-bold text-sm">
                  <FileText className="h-4 w-4" />
                  <span>الغيابات والطلبات والسلوكيات</span>
                </div>
                <p className="text-xs leading-relaxed">
                  تسجيل غياب بدون عذر أو تأخر صباحي يرسل إشعاراً فورياً لولي الأمر، والموافقة على طلب الإجازة تحوّل أيامه تلقائياً إلى «غياب بعذر» في سجل المواظبة.
                </p>
              </div>
              <div className="gold-note-box p-4 space-y-2">
                <div className="flex items-center gap-2 text-navy-900 dark:text-gold-300 font-bold text-sm">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>التقارير والنسخ الاحتياطي</span>
                </div>
                <p className="text-xs leading-relaxed">
                  يمكنك تصدير جداول الطلبة والإجازات والسلوكيات بصيغة CSV متوافقة مع Excel العربي، أو تنزيل نسخة احتياطية JSON من تبويب الأرشيف.
                </p>
              </div>
            </div>

            <div className="gold-note-box p-5 space-y-3">
              <div className="flex items-center gap-2 font-bold text-sm text-navy-900 dark:text-gold-300">
                <Smartphone className="h-4 w-4 text-gold-600 dark:text-gold-400" />
                <span>جاهزية النشر على Android و iPhone والمتاجر (Google Play &amp; App Store)</span>
              </div>
              <ul className="space-y-2 text-xs leading-relaxed list-disc list-inside">
                <li>
                  <strong>التثبيت المباشر PWA:</strong> التطبيق مزوّد بملف Manifest عربي كامل وService Worker وأيقونات PNG قياسية (192×192، 512×512، 180×180 لـ iOS) للتثبيت الفوري على Android و iOS والكمبيوتر.
                </li>
                <li>
                  <strong>التغليف للمتاجر (Capacitor / TWA):</strong> لتوليد حزمة <code>.aab</code> لمتجر Google Play وحزمة <code>.ipa</code> لمتجر Apple App Store انطلاقاً من مجلد البناء <code>dist/</code>، اربط الرابط المنشور عبر Capacitor <code>npx cap add android ios</code> أو Trusted Web Activity (Bubblewrap) مع الإبقاء على نفس الخادم المركزي وقاعدة البيانات الموحدة.
                </li>
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
