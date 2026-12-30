import 'dart:ui';

import 'package:material_ui/material_ui.dart';

import 'scene.dart';
import 'state.dart';

/// Colours that work on glass in light and dark. The same as the ward's dashboard.
class Look {
  const Look._(this.dark);
  final bool dark;
  static Look of(BuildContext c) => Look._(Theme.of(c).brightness == Brightness.dark);
  Color get ink => dark ? const Color(0xFFEAF3F9) : const Color(0xFF10222E);
  Color get soft => dark ? const Color(0xFFA9BDCA) : const Color(0xFF3F5363);
  Color get glass => dark ? const Color(0xB80D1D29) : const Color(0xC4FFFFFF);
  Color get edge => dark ? const Color(0x2EC7DCE6) : const Color(0xE6FFFFFF);
  Color get line => dark ? const Color(0x24FFFFFF) : const Color(0x1F10222E);
  Color get field => dark ? const Color(0xB3071219) : const Color(0xD9FFFFFF);
  Color get sheet => dark ? const Color(0xFF0F202C) : const Color(0xFFF4F9FC);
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

/// Shows the newest answer and the chosen language, also on a page that was opened on top.
class Live extends StatelessWidget {
  const Live(this.builder, {super.key});
  final WidgetBuilder builder;
  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: app, builder: (context, _) => builder(context));
}

/// A page on top of the tabs: title, back button, the same landscape.
class SubPage extends StatelessWidget {
  const SubPage({super.key, required this.title, required this.children});
  final (String, String) title;
  final List<Widget> Function(BuildContext) children;
  @override
  Widget build(BuildContext context) => Live((context) => Scaffold(
    body: RiverBackground(level: 0, child: BackdropGroup(child: SafeArea(bottom: false, child: ListView(
      padding: EdgeInsets.fromLTRB(16, 8, 16, 32 + MediaQuery.paddingOf(context).bottom), keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      children: [
        Row(children: [
          IconButton(onPressed: () => Navigator.pop(context), icon: const Icon(Icons.arrow_back_rounded), iconSize: 28, tooltip: app.t('पछाडि', 'Back')), const SizedBox(width: 4),
          Expanded(child: Text(app.t(title.$1, title.$2), style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700))),
        ]),
        const SizedBox(height: 10), ...children(context),
      ],
    )))),
  ));
}
void openSub(BuildContext context, Widget page) => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => page));

InputDecoration fieldLook(BuildContext context, String label, {String? hint, IconData? icon}) {
  final look = Look.of(context);
  OutlineInputBorder border(Color c, [double w = 1]) => OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide(color: c, width: w));
  return InputDecoration(labelText: label, helperText: hint, helperMaxLines: 3, prefixIcon: icon == null ? null : Icon(icon, color: look.accent), filled: true, fillColor: look.field, border: border(look.line), enabledBorder: border(look.line), focusedBorder: border(look.accent, 2), contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16));
}

class PasswordField extends StatefulWidget {
  const PasswordField(this.controller, {super.key, required this.label, this.hint, this.fresh = false});
  final TextEditingController controller;
  final String label;
  final String? hint;
  final bool fresh; // a new password, not the one in use
  @override
  State<PasswordField> createState() => _PasswordFieldState();
}

class _PasswordFieldState extends State<PasswordField> {
  bool hidden = true;
  @override
  Widget build(BuildContext context) => TextField(
    controller: widget.controller, obscureText: hidden, autocorrect: false, enableSuggestions: false, autofillHints: [widget.fresh ? AutofillHints.newPassword : AutofillHints.password],
    decoration: fieldLook(context, widget.label, hint: widget.hint, icon: Icons.lock_outline_rounded).copyWith(suffixIcon: IconButton(
      onPressed: () => setState(() => hidden = !hidden), icon: Icon(hidden ? Icons.visibility_outlined : Icons.visibility_off_outlined), tooltip: hidden ? app.t('देखाउनुहोस्', 'Show') : app.t('लुकाउनुहोस्', 'Hide'))),
  );
}

class ProblemText extends StatelessWidget {
  const ProblemText(this.text, {super.key});
  final String? text;
  @override
  Widget build(BuildContext context) => text == null ? const SizedBox() : Padding(padding: const EdgeInsets.only(top: 14), child: Semantics(liveRegion: true, child: Text(text!, style: TextStyle(color: Look.of(context).risk('danger'), fontWeight: FontWeight.w600))));
}

/// Two to four choices beside each other, like a switch.
class Switcher extends StatelessWidget {
  const Switcher({super.key, required this.value, required this.options, required this.onChanged});
  final String value;
  final List<(String, IconData?, String)> options;
  final ValueChanged<String> onChanged;
  @override
  Widget build(BuildContext context) {
    final look = Look.of(context);
    return Container(
      padding: const EdgeInsets.all(4), decoration: BoxDecoration(color: look.field, borderRadius: BorderRadius.circular(18), border: Border.all(color: look.line)),
      child: Row(children: [for (final (id, icon, text) in options) Expanded(child: Semantics(
        selected: id == value, button: true,
        child: Material(
          color: id == value ? Look.fill('info') : Colors.transparent, borderRadius: BorderRadius.circular(14), clipBehavior: Clip.antiAlias,
          child: InkWell(onTap: () => onChanged(id), child: Padding(padding: const EdgeInsets.symmetric(vertical: 11, horizontal: 4), child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            if (icon != null) ...[Icon(icon, size: 19, color: id == value ? Colors.white : look.ink), const SizedBox(width: 6)],
            Flexible(child: Text(text, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: id == value ? Colors.white : look.ink))),
          ]))),
        ),
      ))]),
    );
  }
}

class Counter extends StatelessWidget {
  const Counter({super.key, required this.text, required this.value, required this.least, required this.most, required this.onChanged});
  final String text;
  final int value, least, most;
  final ValueChanged<int> onChanged;
  @override
  Widget build(BuildContext context) => Row(children: [
    Expanded(child: Text(text, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16))),
    IconButton.filledTonal(onPressed: value > least ? () => onChanged(value - 1) : null, icon: const Icon(Icons.remove), tooltip: app.t('घटाउनुहोस्', 'Less')),
    SizedBox(width: 44, child: Text('$value', textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700))),
    IconButton.filledTonal(onPressed: value < most ? () => onChanged(value + 1) : null, icon: const Icon(Icons.add), tooltip: app.t('बढाउनुहोस्', 'More')),
  ]);
}

void tell(BuildContext context, String text) => ScaffoldMessenger.of(context)
  ..clearSnackBars()
  ..showSnackBar(SnackBar(content: Text(text), behavior: SnackBarBehavior.floating, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)), margin: const EdgeInsets.fromLTRB(16, 0, 16, 16)));

String when(String iso) {
  final d = DateTime.parse(iso).toUtc().add(const Duration(hours: 5, minutes: 45)); // Nepal time
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return '${d.day} ${months[d.month - 1]}, ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
}
