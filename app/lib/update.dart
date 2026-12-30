import 'package:material_ui/material_ui.dart';

import 'glass.dart';
import 'native.dart';
import 'state.dart';

/// The browser downloads the file, then Android asks whether to install it.
Future<void> downloadUpdate(BuildContext context) async {
  final opened = await Native.download();
  if (!opened && context.mounted) tell(context, app.t('ब्राउजर खुलेन। वडाको QR बाट एप डाउनलोड गर्नुहोस्।', 'No browser opened. Download the app from the ward’s QR code.'));
}

/// On the first screen when the ward's server has a newer app. Not shown during an alert.
class UpdateCard extends StatelessWidget {
  const UpdateCard({super.key});
  @override
  Widget build(BuildContext context) {
    final u = app.update!, look = Look.of(context), notes = app.name(u, 'notes');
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
        BigButton(app.t('अपडेट गर्नुहोस्', 'Update'), icon: Icons.download_rounded, onPressed: () => downloadUpdate(context)),
        TextButton(style: TextButton.styleFrom(minimumSize: const Size.fromHeight(48), foregroundColor: look.accent), onPressed: app.updateLater, child: Text(app.t('पछि', 'Later'))),
        Text(app.t('डाउनलोड भएको फाइल खोलेर “अपडेट” थिच्नुहोस्। तपाईंको विवरण मेटिँदैन।', 'Open the downloaded file and press “Update”. Your details stay.'), style: TextStyle(fontSize: 14, color: look.soft)),
      ]),
    );
  }
}
