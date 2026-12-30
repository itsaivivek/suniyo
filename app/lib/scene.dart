import 'dart:math';

import 'package:material_ui/material_ui.dart';

import 'glass.dart';

/// Uneven rock, the same each time, from -0.5 to 0.5. The website draws the same land (dashboard/src/Scene.tsx).
List<double> rough(int seed, double keep) {
  var s = seed;
  double next() => (s = s * 16807 % 2147483647) / 2147483647 - 0.5;
  final y = List<double>.filled(129, 0);
  var swing = 0.5;
  for (var step = 128; step > 1; step ~/= 2) {
    for (var i = step ~/ 2; i < 128; i += step) { y[i] = (y[i - step ~/ 2] + y[i + step ~/ 2]) / 2 + next() * swing; }
    swing *= keep;
  }
  return y;
}

/// Peaks: where (0 to 1), how high (0 to 1), and how steep to the left and to the right.
const himal = [(0.03, 0.50, 2.6, 2.2), (0.20, 0.74, 3.0, 2.4), (0.33, 0.56, 2.6, 3.0), (0.52, 1.00, 2.9, 3.4), (0.66, 0.70, 3.0, 2.2), (0.83, 0.86, 2.8, 2.7), (0.99, 0.60, 2.4, 2.4)];
List<double> skyline() {
  final n = rough(4211, 0.62);
  return [for (var i = 0; i <= 128; i++) himal.map((p) { final d = i / 128 - p.$1; return p.$2 - (d < 0 ? -d * p.$3 : d * p.$4); }).reduce(max) + n[i] * 0.15];
}
List<double> hill(int seed, double turn) { final n = rough(seed, 0.55); return [for (var i = 0; i <= 128; i++) 0.5 + 0.32 * sin(i / 128 * 5.2 + turn) + 0.18 * sin(i / 128 * 11 + turn * 2) + n[i] * 0.22]; }

final _snow = skyline(), _melt = rough(77, 0.75), _hills = hill(907, 0.8), _near = hill(3331, 3.4);

/// Himal, hills and a river behind the glass. The river stands as high as the real one: it rises once when the
/// screen opens, then rests (saves battery).
class RiverBackground extends StatelessWidget {
  const RiverBackground({super.key, required this.level, required this.child});
  final double level; // 0 dry, 1 danger level
  final Widget child;
  @override
  Widget build(BuildContext context) {
    final dark = Look.of(context).dark, still = MediaQuery.disableAnimationsOf(context);
    return Stack(fit: StackFit.expand, children: [
      RepaintBoundary(child: CustomPaint(painter: _Land(dark))),
      RepaintBoundary(
        child: TweenAnimationBuilder(
          tween: Tween(begin: 0.0, end: 0.15 + 0.5 * level.clamp(0, 1)),
          duration: still ? Duration.zero : const Duration(milliseconds: 1400),
          curve: Curves.easeOutCubic,
          builder: (_, h, _) => CustomPaint(painter: _River(h, dark), child: const SizedBox.expand()),
        ),
      ),
      child,
    ]);
  }
}

class _Land extends CustomPainter {
  _Land(this.dark);
  final bool dark;
  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width, h = size.height, all = Offset.zero & size;
    Shader fade(List<Color> c, [Rect? r]) => LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: c).createShader(r ?? all);
    canvas.drawRect(all, Paint()..shader = fade(dark ? const [Color(0xFF060D16), Color(0xFF0D2132), Color(0xFF274656)] : const [Color(0xFFB9D9EA), Color(0xFFDDEBEE), Color(0xFFF2EBDD)], Rect.fromLTWH(0, 0, w, h * 0.6)));
    if (dark) {
      final r = Random(7);
      for (var i = 0; i < 70; i++) {
        canvas.drawCircle(Offset(r.nextDouble() * w, r.nextDouble() * h * 0.36), 0.5 + r.nextDouble() * 0.8, Paint()..color = const Color(0xFFDCE9F0).withValues(alpha: 0.2 + r.nextDouble() * 0.55));
      }
      final moon = Offset(w * 0.78, h * 0.12), size = w * 0.055;
      canvas.drawCircle(moon, size * 4, Paint()..shader = RadialGradient(colors: [const Color(0xFFE9E4CF).withValues(alpha: 0.20), const Color(0x00E9E4CF)]).createShader(Rect.fromCircle(center: moon, radius: size * 4)));
      canvas.drawCircle(moon, size, Paint()..color = const Color(0xFFE9E4CF));
      for (final (dx, dy, s) in [(-0.3, -0.2, 0.22), (0.25, 0.3, 0.16), (0.3, -0.35, 0.12)]) { canvas.drawCircle(moon + Offset(dx, dy) * size, size * s, Paint()..color = const Color(0xFFD3CDB4)); }
    }
    // Points of one line of mountains: 0 and 1 of its shape are these two heights on the screen.
    List<Offset> line(List<double> y, double low, double high) => [for (var i = 0; i <= 128; i++) Offset(w * i / 128, h * (low + (high - low) * y[i]))];
    void fill(List<Offset> top, List<Color> colors) {
      final path = Path()..moveTo(0, h);
      for (final p in top) { path.lineTo(p.dx, p.dy); }
      path..lineTo(w, h)..close();
      final up = top.map((p) => p.dy).reduce(min);
      canvas.drawPath(path, Paint()..shader = fade(colors, Rect.fromLTWH(0, up, w, h * 0.30)));
    }
    final top = line(_snow, 0.50, 0.17);
    fill(top, dark ? const [Color(0xFF45667B), Color(0xFF1A3244)] : const [Color(0xFF86A9BF), Color(0xFFC7D9DB)]);
    // Snow above one height, and it ends unevenly.
    final snow = Path()..moveTo(top.first.dx, top.first.dy);
    for (final p in top) { snow.lineTo(p.dx, p.dy); }
    for (var i = 128; i >= 0; i--) { snow.lineTo(top[i].dx, max(top[i].dy, h * (0.335 + _melt[i] * 0.16))); }
    canvas.drawPath(snow..close(), Paint()..color = dark ? const Color(0xFFC3D5DF).withValues(alpha: 0.72) : const Color(0xFFFCFDFE).withValues(alpha: 0.94));
    // The side away from the light, from each peak down to the valley on its right.
    for (final (x, _, _, _) in himal) {
      var from = (x * 128).round();
      for (var i = max(0, from - 5); i <= min(128, from + 5); i++) { if (top[i].dy < top[from].dy) from = i; }
      var to = from;
      while (to < 128 && himal.every((p) => p.$1 <= x || to / 128 < p.$1 - (p.$2 - _snow[to]).clamp(0, 1) / p.$3)) { to++; }
      final side = Path()..moveTo(top[from].dx, top[from].dy);
      for (var i = from; i <= to; i++) { side.lineTo(top[i].dx, top[i].dy); }
      final up = top[from], over = top[to].dx - up.dx, deep = h * 0.47, tall = deep - up.dy;
      side..lineTo(up.dx + over * 0.72, up.dy + tall * 0.80)..lineTo(up.dx + over * 0.50, deep)..lineTo(up.dx + over * 0.16, up.dy + tall * 0.78)..lineTo(up.dx + over * 0.30, up.dy + tall * 0.52)..lineTo(up.dx - over * 0.06, up.dy + tall * 0.27)..close();
      final shade = dark ? const Color(0xFF0B1C2A) : const Color(0xFF4F7C9B);
      canvas.drawPath(side, Paint()..shader = fade([shade.withValues(alpha: dark ? 0.50 : 0.38), shade.withValues(alpha: 0)], Rect.fromLTRB(0, up.dy, w, deep)));
    }
    fill(line(_hills, 0.56, 0.42), dark ? const [Color(0xFF18313F), Color(0xFF10232E)] : const [Color(0xFF86AA96), Color(0xFFA9C3AC)]);
    fill(line(_near, 0.76, 0.60), dark ? const [Color(0xFF0F212A), Color(0xFF0A171E)] : const [Color(0xFF5B8A6C), Color(0xFF7BA383)]);
  }

  @override
  bool shouldRepaint(_Land old) => old.dark != dark;
}

class _River extends CustomPainter {
  _River(this.height, this.dark);
  final double height;
  final bool dark;
  @override
  void paint(Canvas canvas, Size size) {
    final top = size.height * (1 - height);
    for (final (shift, up, strength) in [(0.0, 12.0, 0.55), (2.2, 0.0, 1.0)]) {
      final path = Path()..moveTo(0, size.height);
      for (var x = 0.0; x <= size.width + 8; x += 8) { path.lineTo(x, top - up + 7 * sin(x / size.width * 2 * pi * 1.3 + shift + height * 9)); }
      path..lineTo(size.width, size.height)..close();
      final colors = dark ? const [Color(0xFF24566E), Color(0xFF0C2432)] : const [Color(0xFF69AFCB), Color(0xFF2F7898)];
      canvas.drawPath(path, Paint()..shader = LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [for (final c in colors) c.withValues(alpha: strength)]).createShader(Rect.fromLTWH(0, top - 20, size.width, size.height - top + 20)));
    }
    // The moon, or the day, on the water.
    final light = Paint()..strokeCap = StrokeCap.round..strokeWidth = 2;
    for (var i = 0; i < 7; i++) {
      final y = top + 20 + i * 13.0, half = size.width * (0.03 + 0.012 * ((i * 5) % 4)), x = size.width * 0.78 + (i.isEven ? 5 : -6);
      if (y > size.height) break;
      canvas.drawLine(Offset(x - half, y), Offset(x + half, y), light..color = (dark ? const Color(0xFFE9E4CF) : Colors.white).withValues(alpha: 0.34 - i * 0.04));
    }
  }

  @override
  bool shouldRepaint(_River old) => old.height != height || old.dark != dark;
}
