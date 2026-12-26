from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import io, plistlib, struct, sys
from PIL import Image

work = Path(sys.argv[1])
logo = Path(sys.argv[2])
output = Path(sys.argv[3])
archs = [(0x01000007, 'x86_64'), (0x0100000c, 'aarch64')]
alignment = 14
offset = 1 << alignment
header = struct.pack('>II', 0xcafebabe, len(archs))
parts = []
for machine, name in archs:
    binary = (work / ('macos-'+name)).read_bytes()
    magic, cpu, subtype = struct.unpack_from('<III',binary)
    assert (magic,cpu) == (0xfeedfacf,machine)
    header += struct.pack('>IIIII', machine, subtype, offset, len(binary), alignment)
    parts.append((offset,binary))
    offset = (offset+len(binary)+(1 << alignment)-1) & ~((1 << alignment)-1)
universal = bytearray(header)
for offset,binary in parts:
    universal.extend(bytes(offset-len(universal)))
    universal.extend(binary)

info = plistlib.dumps({
    'CFBundleDevelopmentRegion':'he',
    'CFBundleDisplayName':'תביא את החפץ!',
    'CFBundleName':'תביא את החפץ!',
    'CFBundleExecutable':'TaviEtHaHafetz',
    'CFBundleIdentifier':'dev.tavietahafetz.game',
    'CFBundlePackageType':'APPL',
    'CFBundleIconFile':'GameIcon.icns',
    'CFBundleShortVersionString':'1.0',
    'CFBundleVersion':'1',
    'LSMinimumSystemVersion':'12.3',
    'NSHighResolutionCapable':True,
    'NSCameraUsageDescription':'המצלמה משמשת לזיהוי חפצים במשחק.'
})
icon = io.BytesIO()
Image.open(logo).convert('RGBA').save(icon,format='ICNS')
root = 'TaviEtHaHafetz.app/Contents/'
with ZipFile(output,'w',compression=ZIP_DEFLATED,compresslevel=9) as archive:
    for name,data,mode in [('Info.plist',info,0o100644),('MacOS/TaviEtHaHafetz',universal,0o100755),('Resources/GameIcon.icns',icon.getvalue(),0o100644)]:
        item = ZipInfo(root+name)
        item.create_system = 3
        item.external_attr = mode<<16
        archive.writestr(item,data,compress_type=ZIP_DEFLATED,compresslevel=9)
