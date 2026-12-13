import { isReaderSender, isExtensionPageSender } from './reader-sender.js';
import * as standing from './provinces/standing.js';
import * as operations from './provinces/operations.js';
import { aiExplanation, aiWebsite } from './provinces/customs.js';
import { aiFailure } from '../core/ai.js';
void chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'}).catch(()=>{});
void chrome.storage.session.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'}).catch(()=>{});
let startup=Promise.resolve();
const start=()=>startup=startup.catch(()=>{}).then(()=>operations.readSettings()).then(s=>standing.configureTakeover(s.enabled,s.appearance));
void start().catch(console.error);
chrome.runtime.onInstalled.addListener(()=>void start().catch(console.error));
chrome.runtime.onStartup.addListener(()=>void start().catch(console.error));
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local' && changes.settings && ['enabled','appearance'].some(key=>changes.settings.oldValue?.[key]!==changes.settings.newValue?.[key])) void start().catch(console.error);});
chrome.action.onClicked.addListener(()=>void start().then(()=>operations.openReader()).catch(console.error));
chrome.tabs.onRemoved.addListener(id=>{aiExplanation.disposeTab(id);void aiWebsite.disposeTab(id).catch(()=>{});void standing.forgetNative(id,null,true).catch(()=>{});void standing.forgetPdfRequests(id).catch(()=>{});});
chrome.tabs.onUpdated.addListener((id,change)=>{if(change.status==='loading'||change.url)aiExplanation.disposeTab(id);if(change.status==='loading')void aiWebsite.disposeTab(id,undefined,true).catch(()=>{});if(change.url){void aiWebsite.disposeTab(id,change.url).catch(()=>{});void standing.forgetNative(id,change.url).catch(()=>{});void standing.forgetPdfRequests(id,change.url).catch(()=>{});void standing.openLocalPdf(id,change.url).catch(()=>{});}});
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(!isExtensionPageSender(sender))return;
  if(message?.type==='AI_OPEN_WEBSITE'||message?.type==='AI_CANCEL_WEBSITE'){
    void Promise.resolve().then(()=>message.type==='AI_OPEN_WEBSITE'?aiWebsite.open(message,sender):aiWebsite.cancel(message,sender)).then(result=>respond({ok:true,result}),error=>respond({ok:false,error:aiFailure(error)}));return true;
  }
  if(typeof message?.type==='string' && ['AI_FETCH_MODELS','AI_CANCEL_MODELS','AI_TOGGLE_TEST_MODE','AI_SELECT_TEST_MODE','AI_STATUS','AI_SAVE_KEY','AI_DELETE_KEY','AI_DELETE_ALL_KEYS','AI_TEST_KEY','AI_CANCEL_TEST_KEY'].includes(message.type)){
    void aiExplanation.handleMessage(message,sender).then(result=>respond({ok:true,result}),error=>respond({ok:false,error:aiFailure(error)}));return true;
  }
  if(message?.type==='SAVE_SETTING' && sender.frameId===0 && operations.isSettingsPage(sender.url)){
    void operations.savePreference(message.edit).then(result=>respond({ok:true,result}),()=>respond({ok:false}));return true;
  }
  if(message?.type==='SAVE_AI_PREFERENCE' && isReaderSender(sender) && ['aiEnabled','aiIncludeContext'].includes(message.key) && typeof message.enabled==='boolean'){
    void operations.savePreference({key:message.key,value:message.enabled}).then(result=>respond({ok:true,result}),()=>respond({ok:false}));return true;
  }
  let job;
  if(message?.type==='PDF_REQUEST_START') job=standing.preparePdfRequest(sender);
  else if(message?.type==='PDF_REQUEST_END') job=standing.finishPdfRequest(sender,message.token);
  else if(message?.type==='NATIVE_READER') job=standing.useNative(sender);
  else if(message?.type==='MIME_APPEARANCE_SHIELD') job=standing.setMimeAppearanceShield(sender,message.source,message.enabled,message.dark,message.embedded);
  else if(message?.type==='NATIVE_MIME_READER') job=standing.rememberMimeNative(sender,message.source);
  else if(message?.type==='OPEN_SETTINGS' && isReaderSender(sender)) job=start().then(()=>operations.openSettings(sender.tab.id));
  else if(message?.type==='SETTINGS_OPENED') job=operations.settingsOpened(sender,message.openedAt);
  else if(message?.type==='SETTINGS_SAVED' && sender.frameId===0 && operations.isSettingsPage(sender.url)) job=start();
  else return;
  job.then(result=>respond({ok:true,result}),()=>respond({ok:false}));return true;
});
chrome.runtime.onConnect.addListener(port=>{if(!standing.connectPdfRequest(port)&&!aiExplanation.connect(port))port.disconnect();});
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes.settings){aiExplanation.settingsChanged(changes.settings.newValue||{});aiWebsite.settingsChanged(changes.settings.newValue||{});}});
