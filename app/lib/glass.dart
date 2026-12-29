import 'dart:math';
import 'dart:ui';

import 'package:material_ui/material_ui.dart';

import 'state.dart';

/// Colours that work on glass in light and dark. The same as the ward's dashboard.
class Look {
  const Look._(this.dark);
  final bool dark;
  static Look of(BuildContext c) => Look._(Theme.of(c).brightness == Brightness.dark);
  Color get ink => dark ? const Color(0xFFEAF3F9) : const Color(0xFF10222E);
  Color get soft => dark ? const Color(0xFFA9BDCA) : const Color(0xFF3F5363);
  Color get glass => dark ? const Color(0xA8182834) : const Color(0xB8FFFFFF);
  Color get edge => dark ? const Color(0x33FFFFFF) : const Color(0xE0FFFFFF);
  Color get line => dark ? const Color(0x24FFFFFF) : const Color(0x1F10222E);
  Color get field => dark ? const Color(0x990A161F) : const Color(0xCCFFFFFF);
  Color get accent => dark ? const Color(0xFF6CB8F2) : const Color(0xFF0A62AB);
  Color risk(String? level) => switch (level) {
    'danger' => dark ? const Color(0xFFFF8A80) : fill('danger'),
    'warning' => dark ? const Color(0xFFFFA35C) : fill('warning'),
    'watch' => dark ? const Color(0xFFF0C05A) : fill('watch'),
    'info' => accent,
    _ => dark ? const Color(0xFF6FD394) : fill('normal'),
  };

  /// Under white text.
  static Color fill(String? level) => switch (level) {
    'danger' => const Color(0xFFB91C1C), 'warning' => const Color(0xFFA84300), 'watch' => const Color(0xFF7A5200), 'info' => const Color(0xFF0A62AB), _ => const Color(0xFF17713A),
  };
}

IconData riskIcon(String? level) => switch (level) {
  'danger' => Icons.crisis_alert_rounded, 'warning' => Icons.warning_amber_rounded, 'watch' => Icons.visibility_outlined, 'info' => Icons.info_outline_rounded, _ => Icons.check_circle_outline_rounded,
};

/// The river behind the glass. It rises once to the real level when the screen opens, then rests (saves battery).
class RiverBackground extends StatelessWidget {
  const RiverBackground({super.key, required this.level, required this.child});
  final double level; // 0 dry, 1 danger level
  final Widget child;
  @override
  Widget build(BuildContext context) {
    final look = Look.of(context);
    final still = MediaQuery.disableAnimationsOf(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: look.dark ? const [Color(0xFF0C1720), Color(0xFF122A38)] : const [Color(0xFFE9F3F8), Color(0xFFC6DFE9)]),
      ),
      child: Stack(fit: StackFit.expand, children: [
        RepaintBoundary(
          child: TweenAnimationBuilder(
            tween: Tween(begin: 0.0, end: 0.1 + 0.6 * level.clamp(0, 1)),
            duration: still ? Duration.zero : const Duration(milliseconds: 1400),
            curve: Curves.easeOutCubic,
            builder: (_, h, _) => CustomPaint(painter: _River(h, look.dark)),
          ),
        ),
        child,
      ]),
    );
  }
}

class _River extends CustomPainter {
  _River(this.height, this.dark);
  final double height;
  final bool dark;
  @override
  void paint(Canvas canvas, Size size) {
    final top = size.height * (1 - height);
    for (final (shift, up, strength) in [(0.0, 14.0, 0.5), (2.2, 0.0, 1.0)]) {
      final path = Path()..moveTo(0, size.height);
      for (var x = 0.0; x <= size.width + 8; x += 8) {
        path.lineTo(x, top - up + 9 * sin(x / size.width * 2 * pi * 1.3 + shift + height * 9));
      }
      path..lineTo(size.width, size.height)..close();
      final colors = dark ? const [Color(0xFF1F5F84), Color(0xFF123F5B)] : const [Color(0xFF6FB4D6), Color(0xFF3585B4)];
      canvas.drawPath(path, Paint()..shader = LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [for (final c in colors) c.withValues(alpha: strength)]).createShader(Rect.fromLTWH(0, top - 20, size.width, size.height - top + 20)));
    }
  }

  @override
  bool shouldRepaint(_River old) => old.height != height || old.dark != dark;
}

class Glass extends StatelessWidget {
  const Glass({super.key, required this.child, this.padding = const EdgeInsets.all(18), this.radius = 26, this.onTap, this.color});
  final Widget child;
  final EdgeInsets padding;
  final double radius;
  final VoidCallback? onTap;
  final Color? color;
  @override
  Widget build(BuildContext context) {
    final look = Look.of(context);
    final shape = BorderRadius.circular(radius);
    return DecoratedBox(
      decoration: BoxDecoration(borderRadius: shape, boxShadow: [BoxShadow(color: Color(look.dark ? 0x40000000 : 0x1A0E3450), blurRadius: 24, offset: const Offset(0, 10))]),
      child: ClipRRect(
        borderRadius: shape,
        child: BackdropFilter.grouped(
          filter: ImageFilter.blur(sigmaX: 22, sigmaY: 22),
          child: DecoratedBox(
            decoration: BoxDecoration(color: color ?? look.glass, borderRadius: shape, border: Border.all(color: color == null ? look.edge : const Color(0x33FFFFFF))),
            child: Material(type: MaterialType.transparency, child: InkWell(onTap: onTap, borderRadius: shape, child: Padding(padding: padding, child: child))),
          ),
        ),
      ),
    );
  }
}

class BigButton extends StatelessWidget {
  const BigButton(this.text, {super.key, required this.onPressed, this.icon, this.color, this.ink = Colors.white, this.busy = false});
  final String text;
  final VoidCallback? onPressed;
  final IconData? icon;
  final Color? color;
  final Color ink;
  final bool busy;
  @override
  Widget build(BuildContext context) => FilledButton(
    style: FilledButton.styleFrom(
      backgroundColor: color ?? Look.fill('info'), foregroundColor: ink, minimumSize: const Size.fromHeight(58), padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 10),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)), textStyle: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
    ),
    onPressed: busy ? null : onPressed,
    child: busy
        ? const SizedBox.square(dimension: 24, child: CircularProgressIndicator(strokeWidth: 3))
        : Row(mainAxisSize: MainAxisSize.min, mainAxisAlignment: MainAxisAlignment.center, children: [
            if (icon != null) ...[Icon(icon, size: 24), const SizedBox(width: 10)],
            Flexible(child: Text(text, textAlign: TextAlign.center)),
          ]),
  );
}

class Choice extends StatelessWidget {
  const Choice(this.text, {super.key, required this.on, required this.onTap, this.icon});
  final String text;
  final bool on;
  final VoidCallback onTap;
  final IconData? icon;
  @override
  Widget build(BuildContext context) {
    final look = Look.of(context);
    return Semantics(
      selected: on, button: true,
      child: Material(
        color: on ? Look.fill('info') : look.field,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18), side: BorderSide(color: on ? Colors.transparent : look.line)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () { FocusManager.instance.primaryFocus?.unfocus(); onTap(); }, // the keyboard would hide the next button
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 12),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              if (icon != null) ...[Icon(icon, size: 21, color: on ? Colors.white : look.accent), const SizedBox(width: 8)],
              Flexible(child: Text(text, style: TextStyle(color: on ? Colors.white : look.ink, fontWeight: FontWeight.w600))),
            ]),
          ),
        ),
      ),
    );
  }
}

/// A tab that shows live data. It listens by itself, so it is never left with an old answer.
abstract class LiveTab extends StatelessWidget {
  const LiveTab({super.key});
  Widget show(BuildContext context);
  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: app, builder: (context, _) => app.home == null ? const SizedBox() : show(context));
}

class Heading extends StatelessWidget {
  const Heading(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(6, 22, 6, 8), child: Text(text, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)));
}

void tell(BuildContext context, String text) => ScaffoldMessenger.of(context)
  ..clearSnackBars()
  ..showSnackBar(SnackBar(content: Text(text), behavior: SnackBarBehavior.floating, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)), margin: const EdgeInsets.fromLTRB(16, 0, 16, 16)));

String when(String iso) {
  final d = DateTime.parse(iso).toUtc().add(const Duration(hours: 5, minutes: 45)); // Nepal time
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return '${d.day} ${months[d.month - 1]}, ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
}
