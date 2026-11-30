using System;
using System.Windows;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;

namespace ColorfulControlCenter.Installer
{
    public sealed class ButtonBackdrop
    {
        public static readonly DependencyProperty SampleProperty = DependencyProperty.RegisterAttached(
            "Sample", typeof(Brush), typeof(ButtonBackdrop));

        public static Brush GetSample(DependencyObject element)
        {
            return (Brush)element.GetValue(SampleProperty);
        }

        private readonly FrameworkElement scene;
        private readonly ImageBrush artwork;
        private readonly double radius;
        private Size sampleSize;
        private BitmapSource blurred;

        internal ButtonBackdrop(FrameworkElement scene, ImageBrush artwork, double radius)
        {
            this.scene = scene;
            this.artwork = artwork;
            this.radius = radius;
            scene.LayoutUpdated += delegate { Refresh(); };
        }

        internal void Refresh()
        {
            var size = scene.RenderSize;
            if (!scene.IsLoaded || size.Width <= 0 || size.Height <= 0) return;
            if (blurred == null || sampleSize != size)
            {
                sampleSize = size;
                blurred = BlurArtwork(size);
            }
            SampleButtons(scene);
        }

        private BitmapSource BlurArtwork(Size size)
        {
            var visual = new DrawingVisual();
            using (var drawing = visual.RenderOpen())
                drawing.DrawRectangle(artwork, null, new Rect(size));
            visual.Effect = new BlurEffect { Radius = radius, KernelType = KernelType.Gaussian };
            var bitmap = new RenderTargetBitmap((int)Math.Ceiling(size.Width), (int)Math.Ceiling(size.Height),
                96, 96, PixelFormats.Pbgra32);
            bitmap.Render(visual);
            bitmap.Freeze();
            return bitmap;
        }

        private void SampleButtons(DependencyObject parent)
        {
            for (int index = 0; index < VisualTreeHelper.GetChildrenCount(parent); index++)
            {
                var child = VisualTreeHelper.GetChild(parent, index);
                var button = child as ButtonBase;
                if (button == null) SampleButtons(child);
                else if (!(button is RepeatButton) && button.IsVisible && button.ActualWidth > 0 && button.ActualHeight > 0)
                    ApplySample(button);
            }
        }

        private void ApplySample(ButtonBase button)
        {
            var bounds = button.TransformToAncestor(scene).TransformBounds(new Rect(button.RenderSize));
            var sample = GetSample(button) as ImageBrush;
            if (sample == null || sample.ImageSource != blurred)
            {
                sample = new ImageBrush(blurred) { ViewboxUnits = BrushMappingMode.Absolute, Viewbox = bounds };
                button.SetValue(SampleProperty, sample);
            }
            else if (sample.Viewbox != bounds) sample.Viewbox = bounds;
        }
    }
}
