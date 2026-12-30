import 'package:material_ui/material_ui.dart';

import 'glass.dart';
import 'native.dart';
import 'state.dart';

/// The ward's server has a newer app. One press downloads it and opens Android's own question whether to install it.
class UpdateCard extends StatelessWidget {
  const UpdateCard({super.key, this.later = true});
  final bool later;
  @override
  Widget build(BuildContext context) => Live((context) {
    final u = app.update!, look = Look.of(context), notes = app.name(u, 'notes'), now = app.updating, state = now?['state'];
    final done = (now?['done'] as num?)?.toDouble() ?? 0;
    return Glass(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          Icon(Icons.system_update_rounded, color: look.accent), const SizedBox(width: 12),
          Expanded(child: Text(app.t('एपको नयाँ संस्करण आयो', 'A new version of the app is ready'), style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700))),
        ]),
        const SizedBox(height: 6),
        Text(app.t('तपाईंसँग ${app.version} छ, नयाँ ${u['version']} हो।', 'You have ${app.version}. The new one is ${u['version']}.'), style: TextStyle(fontSize: 14, color: look.soft)),
        if (notes.isNotEmpty) Text(notes),
        const SizedBox(height: 12),
        if (state == 'download') ...[
          ClipRRect(borderRadius: BorderRadius.circular(8), child: LinearProgressIndicator(value: done == 0 ? null : done, minHeight: 14, color: look.accent, backgroundColor: look.line)), const SizedBox(height: 8),
          Text(app.t('डाउनलोड हुँदैछ… ${(done * 100).round()}%', 'Downloading… ${(done * 100).round()}%'), textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w600)),
        ] else if (state == 'allow') ...[
          Text(app.t('एक पटक अनुमति चाहिन्छ। तलको बटन थिचेर “Allow from this source” खोल्नुहोस्, अनि फर्केर फेरि अपडेट थिच्नुहोस्।', 'One permission is needed. Press the button, turn on “Allow from this source”, come back and press Update again.')), const SizedBox(height: 12),
          BigButton(app.t('अनुमति दिनुहोस्', 'Give permission'), icon: Icons.settings_rounded, onPressed: () { app.setUpdating(null); Native.allowInstall(); }),
        ] else ...[
          if (state == 'failed') Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(app.t('अपडेट भएन। इन्टरनेट हेरेर फेरि गर्नुहोस्।', 'The update did not work. Check the internet and try again.'), style: TextStyle(color: look.risk('danger'), fontWeight: FontWeight.w600))),
          BigButton(app.t('अपडेट गर्नुहोस्', 'Update'), icon: Icons.download_rounded, onPressed: Native.download),
          if (later) TextButton(style: TextButton.styleFrom(minimumSize: const Size.fromHeight(48), foregroundColor: look.accent), onPressed: app.updateLater, child: Text(app.t('पछि', 'Later'))),
        ],
      ]),
    );
  });
}
