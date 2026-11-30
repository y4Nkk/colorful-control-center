using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using ColorfulControlCenter.Installer;

internal static partial class InstallerChecks
{
    private static void CheckTransitions()
    {
        var completion = new System.Threading.Tasks.TaskCompletionSource<bool>();
        IProgress<InstallProgress> report = null;
        var window = Window(null, path => { throw new Exception("Animation fixture must not launch"); }, (request, progress, confirm) => {
            report = progress;
            return completion.Task;
        });
        window.Resources["MotionMilliseconds"] = 600d;
        var size = new Size(window.ActualWidth, window.ActualHeight);
        CheckWorkspace(window);
        bool motion = SystemParameters.ClientAreaAnimation && !SystemParameters.HighContrast;
        var content = Field<StackPanel>(window, "body");
        var offset = Field<TranslateTransform>(window, "bodyOffset");
        string draft = Path.Combine(root, "motion-draft");
        SelectLocation(window, draft);
        Assert(FindButton((DependencyObject)window.Content, "浏览…") != null, "Fresh install exposes directory picker");
        Click(window, "primary");
        if (motion)
        {
            Assert(content.HasAnimatedProperties && offset.X > 0, "Forward step fades and moves into place");
            Capture(window, "motion-forward", 1, false);
        }
        completion.SetResult(false);
        Wait(window);
        Pump();
        if (motion) Assert(offset.X < 0, "Canceled install replaces forward motion");
        Assert(Stage(window) == InstallerStep.Confirm && Field<string>(window, "selectedDirectory") == draft,
            "Canceling installation preserves the confirmed location");
        Settle(window);
        CheckFixedSize(window, size);
        Assert(content.Opacity == 1 && offset.X == 0, "Transition settles at its base values");
        completion = new System.Threading.Tasks.TaskCompletionSource<bool>();
        Click(window, "primary");
        int serial = Field<int>(window, "transitionSerial");
        var bar = Field<ProgressBar>(window, "progressBar");
        report.Report(new InstallProgress { Phase = "正在准备安装文件", Fraction = 0.999 });
        Pump();
        var value = Field<TextBlock>(window, "progressValue");
        Assert(Field<int>(window, "transitionSerial") == serial && ReferenceEquals(bar, Field<ProgressBar>(window, "progressBar"))
            && !bar.IsIndeterminate && bar.Value == 0.999, "Progress updates in place without replaying step transition");
        Assert(value.Text == "99%", "File preparation does not round up to completion");
        report.Report(new InstallProgress { Phase = "正在安装程序" });
        Pump();
        Assert(bar.IsIndeterminate && !value.IsVisible && Field<TextBlock>(window, "heading").Text == "正在安装程序",
            "Unknown total clears the file preparation percentage");
        completion.SetResult(true);
        Wait(window);
        Settle(window);
        CheckFixedSize(window, size);
        Assert(Stage(window) == InstallerStep.Complete && content.Opacity == 1 && offset.X == 0, "Completion settles after rapid state updates");
        window.Close();
        CheckReducedMotion();
    }

    private static void CheckReducedMotion()
    {
        string installed = Path.Combine(root, "工作空间", "离线安装与升级验证", "Colorful Control Center");
        SeedInstalledFiles(installed);
        var completion = new System.Threading.Tasks.TaskCompletionSource<bool>();
        var window = Window(installed, path => { throw new Exception("Must not launch"); }, (request, progress, confirm) => completion.Task);
        window.Resources["MotionMilliseconds"] = 0d;
        Assert(Field<TextBox>(window, "directoryBox") == null, "Update preserves registered install location");
        Assert(FindButton((DependencyObject)window.Content, "打开目录") != null, "Update exposes current directory action");
        Capture(window, "update-location");
        var summary = SummaryPath(window);
        Assert(summary.Text == installed && summary.TextWrapping == TextWrapping.NoWrap
            && summary.TextTrimming == TextTrimming.CharacterEllipsis,
            "The update summary trims the displayed line while keeping the registered path");
        Click(window, "primary");
        var content = Field<StackPanel>(window, "body");
        Assert(!content.HasAnimatedProperties && Field<TranslateTransform>(window, "bodyOffset").X == 0,
            "Reduced motion shows the new step immediately");
        var bar = Field<ProgressBar>(window, "progressBar");
        Assert(((FrameworkElement)bar.Template.FindName("PART_GlowRect", bar)).Width == 0
            && ((FrameworkElement)bar.Template.FindName("Fill", bar)).Visibility == Visibility.Visible,
            "Reduced motion presents a static indicator during indeterminate progress");
        completion.SetResult(false);
        Wait(window);
        window.Close();
    }

    private static TextBlock SummaryPath(InstallerWindow window)
    {
        var row = Field<StackPanel>(window, "body").Children.OfType<Grid>().Single();
        return (TextBlock)row.Children.OfType<Border>().Single().Child;
    }

    private static void CheckBundledFonts(InstallerWindow window)
    {
        var heading = Field<TextBlock>(window, "heading");
        var primary = Field<Button>(window, "primary");
        var path = SummaryPath(window);
        Assert(primary.FontFamily.Equals(heading.FontFamily), "Title and buttons share the interface font");
        CheckGlyphFont(heading.FontFamily, heading.FontWeight, "安装 Colorful Control Center", "wqy-zenhei.ttf");
        CheckGlyphFont(path.FontFamily, FontWeights.Normal, @"C:\Apps 45%", "google-sans-code.ttf");
        CheckGlyphFont(path.FontFamily, FontWeights.Normal, "中文目录", "wqy-zenhei.ttf");
    }

    private static void CheckGlyphFont(FontFamily family, FontWeight weight, string text, string expectedFile)
    {
        var typeface = new Typeface(family, FontStyles.Normal, weight, FontStretches.Normal);
        var formatted = new FormattedText(text, CultureInfo.GetCultureInfo("zh-CN"), FlowDirection.LeftToRight,
            typeface, 16, Brushes.Black, 1);
        var drawing = new DrawingGroup();
        using (var context = drawing.Open()) context.DrawText(formatted, new Point());
        var fonts = GlyphFonts(drawing).ToArray();
        Assert(fonts.Length > 0 && fonts.All(uri => uri.Scheme == "pack"
            && uri.AbsolutePath.EndsWith("/fonts/" + expectedFile, StringComparison.OrdinalIgnoreCase)),
            "Rendered glyphs use the embedded " + expectedFile + " for " + text + " with " + family.Source
            + " from " + family.BaseUri + ": " + String.Join<Uri>(", ", fonts));
    }

    private static IEnumerable<Uri> GlyphFonts(Drawing drawing)
    {
        var group = drawing as DrawingGroup;
        if (group != null) return group.Children.SelectMany(GlyphFonts);
        var run = drawing as GlyphRunDrawing;
        return run == null ? Enumerable.Empty<Uri>() : new[] { run.GlyphRun.GlyphTypeface.FontUri };
    }

    private static void CheckGlassButtons(InstallerWindow window)
    {
        var primary = Field<Button>(window, "primary");
        var change = Field<Button>(window, "changeLocation");
        var primarySample = ButtonBackdrop.GetSample(primary) as ImageBrush;
        var changeSample = ButtonBackdrop.GetSample(change) as ImageBrush;
        if (SystemParameters.HighContrast)
        {
            Assert(primarySample == null && changeSample == null, "High contrast uses solid system colors");
            return;
        }
        var scene = ((Border)window.Content).Child;
        Assert(primarySample != null && changeSample != null && primarySample.ImageSource is RenderTargetBitmap
            && ReferenceEquals(primarySample.ImageSource, changeSample.ImageSource), "Buttons share the blurred background image");
        Assert(primarySample.Viewbox == Bounds(primary, (Visual)scene) && changeSample.Viewbox == Bounds(change, (Visual)scene),
            "Each button takes a different sample at its current position");
        var backdrop = (Border)primary.Template.FindName("Backdrop", primary);
        var surface = (Border)primary.Template.FindName("Surface", primary);
        Assert(backdrop.Background == primarySample && backdrop.CornerRadius == surface.CornerRadius
            && surface.Effect == null && ((SolidColorBrush)surface.Background).Color.A < 255,
            "The rounded blur layer sits behind translucent tint and sharp button content");
    }

    private static void CheckLocationDisclosure(InstallerWindow window)
    {
        var editor = Field<TextBox>(window, "directoryBox");
        Assert(Stage(window) == InstallerStep.Confirm && (string)editor.Tag == "invalid",
            "A rejected installation directory is visibly invalid");
        OpenErrorDetails(Field<Expander>(window, "locationErrorDetails"));
    }

    private static void OpenErrorDetails(Expander details)
    {
        var content = (FrameworkElement)details.Content;
        var info = (ToggleButton)details.Template.FindName("HeaderSite", details);
        Assert(details.IsVisible && info.IsVisible && !String.IsNullOrEmpty(AutomationProperties.GetName(info))
            && !details.IsExpanded && !content.IsVisible, "Errors start hidden behind a named information button");
        ToggleErrorDetails(details);
        Assert(details.IsExpanded && content.IsVisible, "Clicking the information button reveals the error content");
    }

    private static void ToggleErrorDetails(Expander details)
    {
        var info = (ToggleButton)details.Template.FindName("HeaderSite", details);
        typeof(ToggleButton).GetMethod("OnClick", BindingFlags.Instance | BindingFlags.NonPublic).Invoke(info, null);
        Pump();
    }

    private static void CheckCompactLocation()
    {
        var window = Window(null, path => { throw new Exception("Must not launch"); }, workArea: new Size(650, 395));
        var size = new Size(window.ActualWidth, window.ActualHeight);
        Capture(window, "compact-location");
        CheckWorkspace(window);
        CheckFooter(window);
        Assert(Field<ScrollViewer>(window, "bodyScroll").ScrollableHeight == 0,
            "Compact confirmation fits the install location without scrolling");
        string directory = @"D:\应用软件\硬件调校\笔记本性能管理\测试环境\用于验证安装向导单行省略的目录\用户安装目录\Colorful Control Center 2.0.0";
        SelectLocation(window, directory);
        Capture(window, "compact-editor");
        CheckFixedSize(window, size);
        Assert(Field<ScrollViewer>(window, "bodyScroll").ScrollableHeight == 0,
            "The compact editor fits a long directory without vertical scrolling");
        var editor = Field<TextBox>(window, "directoryBox");
        Assert(editor.FontFamily.Equals(window.FindResource("PathFont")), "The editor shares the packaged path font family");
        var preview = (TextBlock)editor.Template.FindName("PathPreview", editor);
        var host = (ScrollViewer)editor.Template.FindName("PART_ContentHost", editor);
        Assert(preview.IsVisible && host.Opacity == 0 && preview.Text == directory
            && preview.TextTrimming == TextTrimming.CharacterEllipsis && preview.TextWrapping == TextWrapping.NoWrap,
            "Opening the editor shows a single trimmed directory before the field is focused");
        editor.ScrollToHorizontalOffset(host.ScrollableWidth);
        Pump();
        Assert(editor.LineCount == 1 && host.HorizontalOffset > 0 && editor.Text == directory
            && Field<string>(window, "selectedDirectory") == directory, "The complete path is editable on one line");
        var browse = FindButton((DependencyObject)window.Content, "浏览…");
        DependencyObject viewport = VisualTreeHelper.GetParent(browse);
        while (viewport != null && !(viewport is ScrollContentPresenter))
            viewport = VisualTreeHelper.GetParent(viewport);
        Assert(viewport != null && new Rect(((FrameworkElement)viewport).RenderSize)
            .Contains(Bounds(browse, (Visual)viewport)), "The directory picker is visible at 650 by 395 without scrolling");
        window.Close();
        var narrow = Window(null, path => { throw new Exception("Must not launch"); }, workArea: new Size(334, 520));
        CheckWorkspace(narrow);
        CheckFooter(narrow);
        Capture(narrow, "compact-narrow");
        narrow.Close();
    }

    private static void CheckFooter(InstallerWindow window, bool hasSecondary = false)
    {
        var frame = (Border)window.Content;
        var primary = Bounds(Field<Button>(window, "primary"), frame);
        var secondary = Field<Button>(window, "secondary");
        Assert(new Rect(frame.RenderSize).Contains(primary), "Primary action fits inside the window");
        if (hasSecondary)
        {
            var close = Bounds(secondary, frame);
            Assert(secondary.IsVisible && new Rect(frame.RenderSize).Contains(close) && !close.IntersectsWith(primary),
                "Both footer actions are visible without overlap");
        }
        else Assert(!secondary.IsVisible, "Confirmation uses a single footer action");
    }

    private static Rect Bounds(FrameworkElement element, Visual ancestor)
    {
        return element.TransformToAncestor(ancestor).TransformBounds(new Rect(element.RenderSize));
    }

    private static void CheckWorkspace(InstallerWindow window)
    {
        window.UpdateLayout();
        var frame = (Border)window.Content;
        var layout = (Grid)frame.Child;
        var art = frame.Background as ImageBrush;
        Assert(layout.ColumnDefinitions.Count == 0 && (SystemParameters.HighContrast
            ? frame.Background == SystemColors.WindowBrush : art != null && art.Stretch == Stretch.UniformToFill),
            "A single window-wide background is used at every size, with system colors in high contrast");
        var bodyBounds = Bounds(Field<ScrollViewer>(window, "bodyScroll"), frame);
        Assert(Math.Abs(bodyBounds.Left + bodyBounds.Width / 2 - frame.ActualWidth / 2) < 1,
            "The workflow stays centered in the window");
    }

    private static void Settle(InstallerWindow window)
    {
        var time = Stopwatch.StartNew();
        while (HasAnimations(window) && time.ElapsedMilliseconds < 3000) Pump();
        Assert(!HasAnimations(window),
            "Completed animation clocks are released");
    }

    private static bool HasAnimations(InstallerWindow window)
    {
        return Field<StackPanel>(window, "body").HasAnimatedProperties
            || Field<TranslateTransform>(window, "bodyOffset").HasAnimatedProperties
            || Field<FrameworkElement>(window, "actions").HasAnimatedProperties;
    }

    private static Button FindButton(DependencyObject root, string label)
    {
        var button = root as Button;
        if (button != null && Object.Equals(button.Content, label)) return button;
        for (int index = 0; index < VisualTreeHelper.GetChildrenCount(root); index++)
        {
            var match = FindButton(VisualTreeHelper.GetChild(root, index), label);
            if (match != null) return match;
        }
        return null;
    }
}
