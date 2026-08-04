fx_version 'cerulean'
game 'rdr3'

rdr3_warning 'I acknowledge that this is a prerelease build of RedM, and I am aware my resources *will* become incompatible once RedM ships.'

name 'node7-inventory-shell'
author 'NODE7 Development Studios'
description 'Passive standalone NUI shell for node7-inventory.'
version '4.2.1'

lua54 'yes'

ui_page 'html/index.html'
client_script 'client/main.lua'

files {
    'html/index.html',
    'html/style.css',
    'html/app.js'
}
