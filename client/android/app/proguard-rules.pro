# R8 для Glow: классы приложения app.glow.mobile.* сжимаются и переименовываются,
# кроме того, что Capacitor находит по имени и аннотациям (иначе мост JS <-> Java ломается).
# Оптимизацию код не проходит (стандартный proguard-android.txt подключает -dontoptimize): сжатие и обфускация имён
# убирают читаемую структуру для мода, но не меняют поведение.

# Аннотации, дженерики и внутренние классы нужны мосту Capacitor при чтении @CapacitorPlugin / @PluginMethod
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod, Exceptions

# Плагины Capacitor: сам класс, его имя (по нему регистрируется) и методы @PluginMethod, которые вызывает JS
-keep @com.getcapacitor.annotation.CapacitorPlugin public class * extends com.getcapacitor.Plugin {
    <init>(...);
    @com.getcapacitor.PluginMethod public <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
}

# Всё, что WebView вызывает из JavaScript
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Главная активность и всё, что объявлено в манифесте (службы, push, провайдеры), R8 сохраняет сам по manifest-правилам AAPT;
# имя MainActivity закрепляем явно, потому что на него ссылается Capacitor и ярлыки-алиасы значка
-keep public class app.glow.mobile.MainActivity { public *; }

# Стек-трейсы не расшифровываем (карту имён не публикуем), но номера строк оставляем для логов краша
-keepattributes SourceFile, LineNumberTable
-renamesourcefileattribute SourceFile

# Мелкие предупреждения библиотек, которых нет в выпускаемой сборке
-dontwarn org.bouncycastle.**
-dontwarn org.conscrypt.**
-dontwarn org.openjsse.**
