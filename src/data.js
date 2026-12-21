// Each App list entry supplies its route, label, icon filename, and optional tile color.
export const nativeApps = [
  ['alarm','Alarms','alarms'],['battery','Battery Saver','battery'],
  ['calculator','Calculator','calculator'],['calendar','Calendar','calendar'],
  ['camera','Camera','camera'],['cortana','Cortana','cortana'],['datasense','Data Sense','data'],
  ['finance','Finance','finance'],['radio','FM Radio','radio'],['food','Food & Drink','food'],
  ['games','Games','games','#107c10'],['health','Health & Fitness','health'],['help','Help+Tips','help'],
  ['browser','Internet Explorer','browser'],['maps','Maps','maps'],['messages','Messaging','messages'],
  ['music','Music','music','#107c10'],['news','News','news'],['office','Office','office','#eb3c00'],
  ['onenote','OneNote','onenote','#80397b'],['mail','Outlook','mail'],['people','People','people'],
  ['phone','Phone','phone'],['photos','Photos','photos'],['podcasts','Podcasts','podcasts'],
  ['settings','Settings','settings'],['skype','Skype','skype'],['sports','Sports','sports'],
  ['storage','Storage Sense','storage'],['store','Store','store'],['travel','Travel','travel'],
  ['video','Video','video','#107c10'],['wallet','Wallet','wallet']
];
export const apps={
 familyroom:'Family Room',
 search:'Bing',kidcorner:"Kid's Corner",onedrive:'OneDrive',
 ...Object.fromEntries(nativeApps.map(([id,label])=>[id,label]))
};
export const photoUrl=file=>`/media/${file}.webp`;
export const emptyPictures="Snap some pictures and they'll show up here.";
export const photos=[
{file:'coast',name:'Pacific coast',place:'Oregon',alt:'Trees and fog along the Pacific coast'},
{file:'forest',name:'A little adventure',place:'Olympic National Park',alt:'A trail through a mossy forest'},
{file:'alpine',name:'Mountain air',place:'Mount Rainier',alt:'An alpine meadow and mountains'},
{file:'desert',name:'Last light',place:'Central Oregon',alt:'The high desert at sunset'}];
export const people=[
{id:'alex',name:'Alex Morgan',initials:'AM',color:'#a20025',note:'mobile',phone:'(206) 555-0142'},
{id:'anna',name:'Anna Wilson',initials:'AW',color:'#f09609',note:'mobile',phone:'(206) 555-0178'},
{id:'ben',name:'Ben Parker',initials:'BP',color:'#00a300',note:'mobile',phone:'(425) 555-0130'},
{id:'emma',name:'Emma Davis',initials:'ED',color:'#1ba1e2',note:'mobile',phone:'(206) 555-0187'},
{id:'james',name:'James Miller',initials:'JM',color:'#6a00ff',note:'mobile',phone:'(503) 555-0163'},
{id:'julia',name:'Julia Chen',initials:'JC',color:'#e671b8',note:'mobile',phone:'(503) 555-0126'},
{id:'mom',name:'Mom',initials:'M',color:'#a05000',note:'mobile',phone:'(206) 555-0160'},
{id:'sam',name:'Sam Rivera',initials:'SR',color:'#00aba9',note:'mobile',phone:'(425) 555-0128'}];
export const seedThreads={
alex:[{mine:false,text:'Hey! Are we still on for coffee tomorrow?',time:'2:24 PM'},{mine:true,text:'Of course! Same place at 10?',time:'2:26 PM'},{mine:false,text:'Perfect. See you there!',time:'2:28 PM'}],
anna:[{mine:false,text:'The photos look amazing! Send me the rest when you can :)',time:'1:42 PM'}],
ben:[],emma:[{mine:false,text:'Just made a playlist for the weekend.',time:'12:15 PM'}],
james:[],julia:[],mom:[{mine:false,text:'Don’t forget your jacket. Love you!',time:'Yesterday'}],sam:[]};
export const songs=[
{title:'A Sky Full of Stars',artist:'Coldplay',album:'Ghost Stories',cover:'coast',length:268},
{title:'Rather Be',artist:'Clean Bandit',album:'New Eyes',cover:'forest',length:227},
{title:'Stay With Me',artist:'Sam Smith',album:'In the Lonely Hour',cover:'alpine',length:172},
{title:'Riptide',artist:'Vance Joy',album:'Dream Your Life Away',cover:'desert',length:204}];
export const blocked={
store:{title:"Can't connect",body:"We're having trouble connecting to the Store right now. Try again in a little while."},
games:{title:'Sign in to Xbox',body:'To connect to Xbox, sign in with your Microsoft account.'},
onedrive:{title:'Microsoft account required',body:'To use OneDrive, sign in with your Microsoft account.'}};

