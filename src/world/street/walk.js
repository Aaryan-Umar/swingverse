import {
  BufferAttribute, BufferGeometry, CanvasTexture, DynamicDrawUsage,
  Frustum, Group, InstancedMesh, Matrix4, Mesh, Sphere, Vector3
} from 'three'
import { caps, ink as line, oval, rect } from '../blocks/type/letter.js'
import { Batch, rng } from '../batch.js'
import { walkY } from './map.js'

// The sidewalk vignettes use +Z toward the street. The painted faces
// point toward the footpath, the larger color shapes are visible from above.
const pi = Math.PI
const paint = (color, glow = 0) => ({ color, kind: 'paint', glow })
const iron = { color: 0x313045, kind: 'iron' }
const pewter = { color: 0x6c7482, kind: 'iron' }
const tin = { color: 0xb4b4ac, kind: 'zinc' }
const ink = 0x211d30

// Local and express branches, in avenue order.
const routes=['B7','B10','B13','B17','B42','B56','B61','B68']
const wine='#58283e', blue='#24345a', cream='#ffe7b9', rose='#ee5e52', teal='#3b8185'

// A five-print series for the lightboxes. Two colors share the same
// screen with a small offset on fine lines.
function ferry(c,random) {
  rect(c,'#d84b55',0,0,240,422)
  rect(c,'#ea765a',0,99,240,179)
  for(let i=0;i<15;i++)rect(c,'#f48b66',0,156+i*7,240,i*.355)
  oval(c,'#ffbf6b',106,221,87)
  for(let i=0;i<5;i++)rect(c,'#f7a462',62-i*16,162+i*8,200,.75+i*.36)
  caps(c,'AFTER',16,21,198,42,cream,4,.113)
  caps(c,'FIVE',17,69,153,42,cream,8,.123)
  caps(c,'ON THE RIVER',19,123,105,10,wine)
  line(c,blue,'M0 229H43V210H48V224H82V231H159V221H178V213H181V200H185V209H189V220H195V202H205V215H210V189H219V172H222V188H225V193H228V221H240V422H0Z')
  for(let i=0;i<96;i++){
    const x=random()*244, y=239+random()*109
    const light=Math.abs(x-102)<(347-y)*.56
    rect(c,light?'#ee9867':'#545074',x,y,5+random()*23,1+random()*3)
  }
  line(c,wine,'M16 266H143L128 282H46Z M43 233H126V266H43Z M63 222H89V233H63Z')
  rect(c,cream,36,234,95,6)
  rect(c,'#f7ab76',41,251,88,4)
  for(let i=0;i<8;i++)rect(c,'#ee946e',49+i*9,241,6,9)
  line(c,wine,'M143 141l10 2 11-8-11 12Z M174 164l9 1 7-6-7 10Z M49 177l9 4 9-4-9 8Z')
  caps(c,'PILOTS WALK',16,368,171,21,cream)
  caps(c,'THE LAST BOAT LEAVES AT 8',17,397,159,8,'#e78e70')
}

function record(c) {
  rect(c,'#499092',0,0,240,422)
  oval(c,'#f08169',185,136,183)
  oval(c,'#23223d',163,148,171)
  for(let i=0;i<11;i++){
    c.beginPath()
    c.arc(163,148,79+i*8,0,6.29)
    c.lineWidth=i%4?1.25:3
    c.strokeStyle='#404266'
    c.stroke()
  }
  line(c,'#575380','M70 -10L164 148 132 -10Z M216 316L164 148 237 300Z')
  oval(c,rose,163,148,63)
  oval(c,cream,163,148,7)
  caps(c,'SIDE B',131,111,64,13,cream)
  caps(c,'33',154,170,18,13,wine)
  caps(c,'LATE',15,224,116,51,wine,4,.09)
  caps(c,'LATE',12,220,116,51,cream,4,.09)
  caps(c,'SET',14,285,166,74,wine,8,.09)
  caps(c,'SET',11,281,166,74,cream,8,.09)
  caps(c,'VINYL NIGHT',13,373,123,15,'#213552')
  caps(c,'VALE AVE   FRI   8PM',14,397,141,10,'#213552')
}

function blossom(c) {
  rect(c,'#303155',0,0,240,422)
  line(c,'#3b8882','M60 428Q110 363 108 291Q153 193 217 103 M113 298Q81 259 34 245',9)
  line(c,'#286163','M92 353Q15 355 22 288Q83 288 92 353 M110 309Q122 233 247 250Q174 316 110 309')
  for(const [x,y,r] of [[177,152,1],[44,239,.65]]){
    c.save()
    c.translate(x,y)
    c.scale(r,r)
    for(let i=0;i<7;i++){
      c.rotate(pi*2/7)
      line(c,i%2?'#e86874':'#ed8d82','M-3 6 C-65 -63 -34 -106 -2 -101 Q53 -121 38 -53 Q28 -23 -3 6')
      line(c,'#faafa0','M0 -8Q11 -23 16 -67L15 -28Z')
    }
    oval(c,rose,-4,0,32)
    oval(c,'#ffc16c',-2,0,20)
    for(let i=0;i<12;i++)oval(c,cream,Math.cos(i*.524)*27,Math.sin(i*.524)*27,3)
    c.restore()
  }
  caps(c,'NIGHT',13,19,140,39,cream)
  caps(c,'BLOOM',15,64,172,44,blue)
  caps(c,'BLOOM',12,62,172,43,cream)
  caps(c,'GARDEN WALK',14,367,203,24,cream)
  caps(c,'OPEN UNTIL 10 PM',15,398,159,11,'#f69284')
}

function network(c,terminal) {
  rect(c,'#c1c7b8',0,0,240,422)
  rect(c,'#263653',0,0,240,63)
  caps(c,'BROOKLYN',14,14,143,20,'#ebdfcc')
  caps(c,'RIVER DISTRICT',15,42,106,8,'#ebdfcc')
  line(c,'#76a2b3','M0 63H240V101L116 97 39 114 0 109Z')
  for(let i=0;i<17;i++)rect(c,'#dad6c3',0,114+i*14,240,4)
  for(let i=0;i<11;i++)rect(c,'#f2e9d2',i*23+4,113,4,227)
  rect(c,'#91a07d',77,201,72,35)
  const colors=['#a87e41','#78494b',rose,'#3f8975','#3d679a','#895981','#2a736b','#536275']
  for(let i=0;i<routes.length;i++){
    const x=i*28+23
    line(c,colors[i],'M'+x+' 110v59l-10 24v114l10 20v21',3.6)
    for(const [u,y] of [[x,110],[x,162],[x-10,202],[x-10,248],[x-10,302]]){
      oval(c,colors[i],u,y,5)
      oval(c,cream,u,y,2.9)
    }
    rect(c,colors[i],x-13,347,26,18)
    caps(c,routes[i],x-10,351,20,10,'#fffaeb')
  }
  caps(c,'PILOTS WALK',42,87,79,9,blue)
  line(c,blue,'M0 178H240M0 183H240',2)
  rect(c,blue,0,378,240,44)
  caps(c,terminal,14,392,113,13,'#f6e3cb')
  caps(c,'BUS AND RAIL',157,395,65,8,'#ecc585')
}

// A screenprint for the playhouse. The wing cuts through the moon
// and the last two feathers run down into the type.
function songbird(c){
  const black='#201e3a', orange='#f69b62'
  rect(c,wine,0,0,240,422)
  oval(c,rose,173,102,175)
  for(let i=0;i<40;i++)rect(c,'#b33745',0,5+i*7,242,.47+i*.019)
  oval(c,cream,138,119,101)
  oval(c,orange,138,119,94)
  oval(c,cream,142,120,91)
  line(c,black,'M0 289L0 244L73 186L102 141Q49 120 26 6Q61 58 97 62L91 12Q125 44 146 106Q163 78 190 99L225 94L196 102L212 115L182 110Q149 125 147 158Q143 188 86 198L45 247L29 247L77 201Z')
  line(c,wine,'M72 194L126 136L94 109L93 69Q130 109 133 134L140 114Q153 165 72 194')
  line(c,rose,'M100 178L129 145Q76 156 22 229L42 222L0 271Z')
  oval(c,orange,177,98,4)
  line(c,black,'M0 239L223 422H0Z')
  caps(c,'LARK',14,243,202,95,rose,3,.08)
  caps(c,'LARK',11,239,202,95,cream,3,.08)
  caps(c,'FINCH PLAYHOUSE',15,352,202,22,cream,12)
  caps(c,'8 PM    THUR TO SUN',16,388,123,11,orange)
}

function pool(c){
  const gold='#ffd06f', dark='#163e58', mint='#94ceba'
  rect(c,dark,0,0,240,422)
  oval(c,teal,120,153,107)
  rect(c,teal,13,153,214,235)
  for(const x of [11,17,23]){
    const r=120-x
    line(c,gold,'M'+x+' 349V153a'+r+' '+r+' 0 0 1 '+r*2+' 0V349',2)
  }
  oval(c,gold,137,169,73)
  for(let i=0;i<6;i++)rect(c,rose,76,152+i*6,124,i*.75)
  rect(c,dark,26,183,188,168)
  for(let i=0;i<8;i++){
    line(c,i%2?teal:mint,'M28 '+(191+i*15)+'q49 -11 91 0t94 0',5)
  }
  line(c,dark,'M42 206V121Q42 99 52 100Q65 100 64 122 M91 206V121Q94 99 104 100Q116 100 115 122 M40 142H91M40 162H91M40 182H91',9)
  line(c,cream,'M39 205V121Q39 99 50 100Q63 100 62 122 M89 205V121Q92 99 102 100Q114 100 113 122 M39 140H89M39 160H89M39 180H89',5)
  caps(c,'BATHS',34,269,177,49,dark,4,.09)
  caps(c,'BATHS',30,265,177,49,cream,4,.09)
  caps(c,'SUMAC STREET',38,326,165,16,gold)
  rect(c,dark,0,354,240,68)
  caps(c,'EARLY SWIM',32,369,178,21,mint,13)
  caps(c,'OPEN AT 6',78,399,83,10,cream)
}

function tug(c){
  rect(c,'#e0cc97',0,0,136,240)
  oval(c,rose,86,99,48)
  caps(c,'TUG DAY',6,10,122,31,wine,4,.08)
  caps(c,'TIDAL AVE',8,46,69,10,blue)
  line(c,teal,'M0 164L22 159 44 164 112 155 136 161V240H0Z')
  for(let i=0;i<5;i++){
    line(c,i===1?cream:blue,'M0 '+(162+i*7)+'q9 -5 18 0t18 0t18 0t18 0t18 0t18 0t18 0t18 0',2)
  }
  line(c,blue,'M14 130L80 133 130 119 113 159 31 156Z M33 108H111V134H33Z M45 94H96V112H45Z M36 74H48V107H36Z')
  rect(c,cream,37,119,68,5)
  for(let i=0;i<5;i++)rect(c,'#f7b45f',50+i*9,99,6,9)
  for(const x of [37,61,84,108]){
    oval(c,wine,x,x<72?151:144,9)
    oval(c,teal,x,x<72?151:144,4)
  }
  line(c,wine,'M29 75H54V83H29Z M17 137L78 142 126 126 123 133 79 149 22 143Z')
  line(c,blue,'M81 96V62H84V96 M83 65L110 70 83 78Z M69 94V82H70V94')
  caps(c,'OPEN DECKS',8,201,118,16,cream)
  caps(c,'SUNDAY   10 AM',8,222,88,10,blue)
}

function letterpress(c){
  rect(c,'#2a2337',0,0,136,240)
  for(let i=0;i<3;i++){
    c.save()
    c.translate(114,38+i*41)
    c.rotate((i-1)*.16)
    oval(c,i===1?rose:teal,0,0,48)
    rect(c,'#2a2337',-94,-14,117,28)
    caps(c,'TYPE',-91,-13,79,26,cream,4)
    c.restore()
  }
  line(c,cream,'M0 121L136 154V240H0Z')
  caps(c,'FAIR',7,155,122,48,rose)
  caps(c,'FAIR',5,153,122,48,wine)
  caps(c,'SMALL PRESS',8,208,120,12,wine,11)
  caps(c,'SAT  9 TO 5    ATLAS ST',8,224,108,8,wine)
}

function lunar(c){
  const night='#17234b'
  rect(c,night,0,0,136,240)
  oval(c,'#5e5c99',72,87,60)
  for(let i=0;i<27;i++){
    oval(c,cream,(33*i+14)%136,(i*41)%159,i%4===0?1.3:.54)
  }
  oval(c,'#f7d395',72,84,42)
  oval(c,night,86,72,37)
  for(let i=0;i<4;i++)line(c,rose,'M8 '+(85+i*6)+'C5 153 139 64 133 '+(50+i*4),1.4)
  line(c,cream,'M83 53L86 64 98 68 86 70 83 83 79 70 68 67 79 64Z')
  caps(c,'LUNAR',6,150,123,32,rose,3,.07)
  caps(c,'LUNAR',4,148,123,32,cream,3,.07)
  caps(c,'NIGHTS',6,184,123,24,cream)
  caps(c,'PRISM STREET',7,215,111,11,'#b7aede')
  caps(c,'OPEN SKY LAB    FRI   7 PM',7,229,111,6,'#b7aede')
}

function gilt(c){
  const pine='#164458', brass='#ecb350'
  rect(c,pine,0,0,136,240)
  for(let i=0;i<9;i++){
    const x=7+i*14
    rect(c,brass,x,4,11,151-i*6)
    rect(c,cream,x+1,4,4,148-i*6)
    if(i!==2&&i!==6)rect(c,pine,x+8,0,9,81-i*6)
  }
  line(c,rose,'M0 132L136 75V100L0 157Z')
  line(c,pine,'M0 143L136 84V89L0 148Z')
  caps(c,'GILT',5,149,91,28,cream)
  caps(c,'HALL',6,182,123,29,brass)
  caps(c,'WEEKEND PIANO',7,217,122,12,cream)
  caps(c,'AT THE ARCADE     7 PM',7,232,90,5,cream)
}

// The stepped case and the inlaid brass dial share a twelve-point star.
function dial(c){
  const burnt='#904237', black='#2a3042'
  rect(c,black,0,0,232,232)
  oval(c,'#ba8e4b',116,116,111)
  oval(c,'#ffecc2',116,116,105)
  oval(c,'#c19c6b',116,116,88)
  oval(c,'#fff1ce',116,116,85)
  for(let i=0;i<60;i++){
    c.save()
    c.translate(116,116)
    c.rotate(pi*i/30)
    if(i%5===0){
      line(c,'#edd7ad','M0 -48L14 -10 0 -2 -14 -10Z')
      line(c,black,'M-4 -100H4L2 -84H-2Z')
    }else rect(c,black,-1,-99,2,6)
    c.restore()
  }
  for(let i=1;i<=12;i++){
    const a=i*pi/6,w=i<10 ? 11 : 20
    caps(c,String(i),116+69*Math.sin(a)-w/2,108-69*Math.cos(a),w,17,black)
  }
  caps(c,'ATLAS',89,82,54,11,burnt,14)
  line(c,black,'M103 111L177 94 200 97 180 102 103 116Z M108 98L142 155 141 170 131 158Z')
  oval(c,burnt,116,116,8)
  oval(c,cream,116,116,3)
}

function papersheet(c,i,random) {
  const name=['EAVE BEAT','STEW SHEET','8PM PRESS'][i]
  const title=['ROOFTOPS BLOOM','STEAM IS BACK','LATE SETS'][i]
  const accent=[wine,teal,blue][i]
  rect(c,'#e8d5b6',0,0,208,176)
  rect(c,accent,0,0,208,38)
  caps(c,name,10,6,188,26,cream,5,i ? .088 : 0)
  caps(c,title,7,45,194,20,accent,4)
  rect(c,accent,7,70,194,2)
  for(let j=0;j<43;j++){
    const u=j%3,y=78+Math.floor(j/3)*6
    rect(c,'#8b7065',8+65*u,y,44+random()*14,2)
  }
  rect(c,'#54707b',7,76,121,69)
  if(i===0){
    line(c,blue,'M54 136V98H100V136Z M46 97L77 85 108 97Z M32 129L12 137V145H127V129Z')
    for(let j=0;j<6;j++)rect(c,'#98716a',57+j*7,99,5,35)
    for(let j=0;j<18;j++)oval(c,j%3?'#c86659':cream,10+random()*111,122+random()*16,3)
  }else if(i===1){
    line(c,cream,'M29 111Q68 91 107 111Q103 141 68 138Q31 141 29 111')
    oval(c,rose,68,111,35,8)
    for(let j=0;j<3;j++){
      line(c,'#eccdb1','M'+(55+14*j)+' 103c12 -10 -10 -12 1 -22',4)
    }
  }else{
    oval(c,'#222139',64,111,34)
    oval(c,rose,64,111,13)
    oval(c,cream,64,111,3)
  }
}

function reflection(c,random){
  const haze=c.createLinearGradient(0,0,0,136)
  haze.addColorStop(0,'#455369')
  haze.addColorStop(.62,'#908694')
  haze.addColorStop(1,'#436076')
  rect(c,haze,0,0,244,136)
  for(let i=0;i<12;i++){
    const x=i*23-8,y=10+random()*57
    rect(c,i%2?'#45566e':'#4c5f74',x,y,23,88)
    for(let j=0;j<9;j++){
      rect(c,random()<.18?'#b09487':'#364b63',x+3+j%3*6,y+5+Math.floor(j/3)*7,4,5)
    }
  }
  rect(c,'#374457',0,89,244,13)
  rect(c,'#597986',0,104,244,2)
  rect(c,'#33495d',0,124,244,12)
  line(c,'#99b4ba6a','M20 136L138 0H178L60 136Z M75 136L193 0H200L82 136Z M163 136L254 28V53L184 136Z')
  for(let i=0;i<32;i++)oval(c,'#e2cbc0',3.3+i*7.69,50,1.29)
}

function rolls(c,pretzel) {
  rect(c,'#713c3e',0,0,336,154)
  for(let i=0;i<8;i++){
    const x=45+i%4*79,y=38+Math.floor(i/4)*76
    oval(c,'#372339',x+4,y+4,38,32)
    if(pretzel) {
      c.save()
      c.translate(x,y)
      const curl='M-19 22 C42 -27 -4 -34 -24 -11 C-57 31 57 31 24 -11 C4 -34 -42 -27 19 22'
      line(c,'#a84124',curl,15)
      line(c,'#f4a74e',curl,9)
      for(let j=0;j<4;j++)rect(c,cream,7*j-11,15,3,3)
      c.restore()
    } else {
      oval(c,'#d58b4a',x,y,36,31)
      line(c,'#994631','M'+(x-11)+' '+(y+11)+'q-18 -47 21 -29q27 33 -17 34q-11 -18 10 -18',8)
      oval(c,'#fdd58a',x-17,y-22,10,4,-.42)
    }
  }
  rect(c,'#f7be7f',0,70,336,8)
}

// All illustrations share one page. Temporary negative U coordinates
// distinguish the printed faces from the stock UVs of unprinted shapes.
function printPage(low,borough){
  const canvas=document.createElement('canvas')
  const height=borough ? 1280 : 1024
  canvas.width=low?1024:1280
  canvas.height=low?1024:height
  const c=canvas.getContext('2d',{willReadFrequently:true}), random=rng(7643), uv={}
  c.scale(canvas.width/1280,canvas.height/height)
  rect(c,'#fff',0,0,1280,height)
  function tile(id,x,y,w,h,draw){
    c.save()
    c.translate(x,y)
    c.beginPath()
    c.rect(0,0,w,h)
    c.clip()
    draw(c,random)
    for(let i=0;i<w*h/129;i++){
      rect(c,i%2?'#49234724':'#fff4b729',random()*w,random()*h,1+random()*3,1)
    }
    c.restore()
    const u=-(x+2)/1280, v=1-(y+h-2)/height, r=-(x+w-2)/1280, t=1-(y+2)/height
    uv[id]=[[u,v],[r,v],[r,t],[u,t]]
  }
  const terminal=borough?'SUNDIAL PL':'MERIDIAN ST'
  const posters=[ferry,record,blossom,c=>network(c,terminal)]
  posters.forEach((draw,i)=>tile('poster'+i,8+256*i,8,240,422,draw))
  tile('poster4',1032,8,240,422,songbird)
  tile('poster5',1032,446,240,422,pool)
  for(let i=0;i<3;i++)tile('news'+i,8+i*224,446,208,176,c=>papersheet(c,i,random))
  tile('mail',686,446,151,146,c=>{
    rect(c,'#e1dfca',0,0,151,146)
    rect(c,blue,0,0,151,59)
    rect(c,rose,0,59,151,9)
    caps(c,'MAIL',12,11,125,37,cream)
    caps(c,'LAST PICKUP',12,78,120,13,blue)
    caps(c,'6 PM',13,101,77,31,blue)
  })
  tile('keep',853,446,154,146,c=>{
    rect(c,'#c2c2ac',0,0,154,146)
    caps(c,'KEEP',12,12,123,41,teal)
    caps(c,'IT',12,57,42,29,blue)
    caps(c,'CLEAN',12,95,131,38,teal)
  })
  for(let j=0;j<routes.length;j++){
    tile('route'+j,8+j*128,640,112,58,c=>{
      rect(c,'#2a509a',0,0,112,98)
      caps(c,routes[j],9,7,94,44,'#fffcdf',5)
    })
  }
  const strips=['PILOTS WALK',terminal,'RIVETER AV','SUMAC ST','ATLAS ST','FERRIS  714','PRISM ST','TONIGHT']
  for(let i=0;i<strips.length;i++){
    tile('strip'+i,8+i*128,707,112,34,c=>{
      rect(c,i<2?'#f5efcf':i===7?wine:'#dfbd8f',0,0,112,34)
      caps(c,strips[i],7,7,98,20,i===7?cream:blue)
    })
  }
  for(let i=0;i<2;i++){
    tile('menu'+i,8+i*384,756,368,83,c=>{
      rect(c,i?teal:wine,0,0,368,83)
      caps(c,i?'CURLY PRETZELS':'JUNE BUNS',11,10,249,61,cream,6,.08)
      oval(c,i?'#ffbb52':rose,315,42,38,34)
      caps(c,'2.50',289,27,56,28,i?wine:cream)
    })
    tile('stock'+i,8+i*350,855,336,154,c=>rolls(c,i))
  }
  tile('reflection',771,756,244,136,reflection)
  tile('flyer',772,907,154,102,c=>{
    rect(c,'#e6b58c',0,0,154,102)
    caps(c,'FREE',10,8,124,43,wine,3,.12)
    caps(c,'PRINT',38,56,103,31,blue)
    line(c,blue,'M10 54H30V66H25V76H15V66H10Z M15 79H25V91H15Z')
    line(c,'#e6b58c','M126 0L111 73 121 57 78 69 118 70 118 102H111L111 67 123 0Z')
  })
  tile('freight',1032,883,240,128,c=>{
    rect(c,'#d4aa74',0,0,240,128)
    rect(c,wine,7,7,226,114)
    rect(c,'#e5c392',12,12,216,104)
    for(const x of [39,97]){
      line(c,wine,'M'+x+' 20l-24 30h14v26h20v-26h14Z')
    }
    rect(c,wine,19,83,96,5)
    caps(c,'THIS WAY UP',19,94,96,15,wine,4)
    rect(c,wine,124,17,4,95)
    caps(c,'GLASS',138,20,82,24,wine)
    line(c,wine,'M149 51H205Q205 81 181 83V100H199V107H155V100H173V83Q149 81 149 51')
    line(c,'#e5c392','M174 50H185L176 61H186L170 79L176 67H166Z')
  })
  if(borough){
    const notices=[tug,letterpress,lunar,gilt]
    notices.forEach((draw,i)=>tile('poster'+(6+i),8+144*i,1032,136,240,draw))
    tile('dial',588,1036,232,232,dial)
    tile('books',834,1032,210,76,c=>{
      rect(c,wine,0,0,210,76)
      caps(c,'BOOK SWAP',8,8,193,36,cream,5)
      caps(c,'TAKE ONE   LEAVE ONE',10,53,190,14,'#f5b65c')
    })
    tile('flowers',1056,1032,214,76,c=>{
      rect(c,'#2d4f53',0,0,214,76)
      caps(c,'MUMS',8,9,109,40,cream,4,.11)
      caps(c,'FRESH CUT',7,56,120,12,'#f79986')
      oval(c,'#eebb56',170,38,34,32)
      caps(c,'5.00',145,24,48,28,wine,3)
    })
    tile('prints',834,1121,210,69,c=>{
      rect(c,'#e7d6ab',0,0,210,69)
      caps(c,'PRINT CLUB',7,9,191,34,blue,6,.09)
      caps(c,'TAKE A POSTCARD',8,49,192,13,rose,11)
    })
    tile('wire',1056,1121,214,69,c=>{
      rect(c,'#af462e',0,0,214,69)
      caps(c,'TIDAL WIRE',6,8,202,33,cream)
      caps(c,'BROOKLYN   NO  317',8,49,198,12,cream,8)
    })
    tile('dock',834,1202,436,67,c=>{
      rect(c,teal,0,0,436,67)
      for(let i=0;i<7;i++){
        const x=31+i*62
        line(c,cream,'M'+(x-18)+' 44L'+x+' 17l18 27',7)
        line(c,'#212d47','M'+(x-20)+' 50h40',5)
      }
    })
  }
  tile('receipt',940,903,78,106,c=>{
    rect(c,'#eddfc9',0,0,78,106)
    caps(c,'JUNE',6,5,65,15,blue,4)
    rect(c,wine,5,24,68,1)
    for(let y=30;y<63;y+=6) {
      rect(c,blue,5,y,17+Math.sin(y)*5,2)
      rect(c,blue,52,y,18,2)
    }
    rect(c,blue,5,67,68,2)
    caps(c,'2.50',47,73,24,8,wine,3)
    for(let j=5;j<72;j+=3)rect(c,blue,j,86,j%5?1:2,12)
  })
  const map=new CanvasTexture(canvas)
  map.anisotropy=4
  return {map,uv,blank:1-975/height}
}

function print(b,x,y,z,w,h,key,glow=0,kind='paper'){
  const l=x-w/2,r=x+w/2,t=y+h/2,a=y-h/2
  b.quad([l,a,z],[r,a,z],[r,t,z],[l,t,z],{color:0xffffff,kind,glow},b.prints[key])
}

function label(b, x, y, z, w, h, style) {
  const l=x-w/2, r=x+w/2, t=y+h/2, a=y-h/2
  b.quad([l,a,z],[r,a,z],[r,t,z],[l,t,z],style)
}

function lid(b, x, y, z, w, d, style) {
  const l=x-w/2, r=x+w/2, t=z+d/2, a=z-d/2
  b.quad([l,y,t],[r,y,t],[r,y,a],[l,y,a],style)
}

function plug(b) {
  b.rod([0,0,0],[0,.76,0],.16,iron,8,.146,false)
  b.rod([0,0,0],[0,.155,0],.216,iron,8,.153,false)
  b.rod([-.28,.5,0],[.29,.5,0],.1,pewter,6)
  b.rod([0,.485,.055],[0,.485,.31],.135,iron,8,.116)
  b.box(0,.485,.33,.09,.09,.06,pewter)
  b.rod([0,.67,0],[0,.74,0],.15,pewter,8,.195,false)
  b.rod([0,.74,0],[0,.816,0],.195,tin,8,.168,false)
  b.rod([0,.816,0],[0,.893,0],.168,tin,8,.077)
  b.rod([0,.88,0],[0,.946,0],.054,pewter,5)
  for(const side of [-1,1]){
    b.rod([.276*side,.5,0],[.319*side,.5,0],.064,iron,4,.053)
  }
  // The short retaining chain hangs loose between the two cast caps.
  const a=[.014,.385,.288],mid=[.241,.114,.24],d=[.27,.438,.047]
  const link=t=>{
    const u=1-t
    return a.map((p,i)=>p*u*u+2*t*u*mid[i]+t*t*d[i])
  }
  for(let i=0;i<9;i++){
    const p=link(i/9),q=link((i+1)/9)
    b.quad(p,q,[q[0]+.014,q[1]+.012,q[2]+.013],[p[0]+.014,p[1]+.012,p[2]+.013],i%2?pewter:tin)
  }
  b.push(0,0,0,pi)
  label(b,0,.512,.164,.147,.078,0x594a4b)
  label(b,0,.536,.169,.104,.009,0xb09a83)
  b.tri([-.071,.474,.17],[-.012,.473,.17],[-.058,.49,.17],0x947264)
  b.pop()
}

function litterBin(b,body) {
  b.rod([0,0,0],[0,.725,0],.296,paint(body),10,.361,false)
  b.rod([0,.71,0],[0,.81,0],.357,iron,10,.389,false)
  b.rod([0,.81,0],[0,.94,0],.389,tin,10,.26,false)
  b.rod([0,.94,0],[0,.954,0],.26,0x6a6c72,10,.18,false)
  b.rod([0,.954,0],[0,.836,0],.18,0x393141,10,.171,false)
  b.rod([0,.836,0],[0,.831,0],.171,ink,10,0,false)
  for(const angle of [0,pi]){
    b.push(0,0,0,angle)
    print(b,.01,.546,.358,.148,.137,'keep')
    for(let i=-2;i<=2;i++){
      b.push(0,0,0,pi*(i+.5)/5)
      b.quad([-.034,.069,.293],[-.013,.069,.293],[-.038,.423,.324],[-.071,.561,.336],0x272b39)
      b.pop()
    }
    b.pop()
  }
}

function papers(b, random, count, first) {
  // The last edition, the food supplement and the free weekly.
  const colors=[0xa43543,0xd18b39,0x2c6488]
  for(let i=0; i<count; i++){
    const issue=(i+first)%3, y=issue===1 ? 1.07 : 1.19
    b.push((i-(count-1)/2)*.68,0,random()*.11-.05,pi+.18*(random()-.5))
    const body=paint(colors[issue])
    b.box(0,.068,0,.54,.13,.42,iron)
    b.box(0,.33,0,.305,.54,.28,body)
    b.box(0,y-.31,0,.58,.62,.5,body)
    b.box(0,y-.026,0,.606,.067,.54,body)
    label(b,0,y-.32,.26,.493,.484,0x382734)
    print(b,0,y-.309,.275,.454,.382,'news'+issue)
    b.tri([-.211,y-.49,.285],[-.103,y-.49,.285],[-.211,y-.456,.285],0xeadfca)
    label(b,.212,y-.026,.281,.103,.039,tin)
    label(b,.202,y-.026,.289,.066,.014,iron)
    b.tri([-.289,y-.042,.275],[-.158,y-.061,.275],[-.286,y-.063,.275],0xcaaf91)
    b.box(-.009,y-.528,.289,.271,.032,.086,tin)
    b.push(0,0,0,pi)
    if(i===0) print(b,.017,y-.271,.266,.298,.198,'flyer')
    else print(b,.074,y-.264,.266,.162,.282,'poster'+issue)
    label(b,-.084,y-.105,.269,.131,.031,0x573847)
    label(b,.082,y-.46,.269,.111,.029,0xae7c69)
    b.pop()
    lid(b,-.132,y+.016,-.118,.223,.078,0xe4c5a4)
    lid(b,.19,y+.016,.02,.046,.386,0x6c5360)
    b.pop()
  }
}

function mailbox(b) {
  const blue=paint(0x28467d)
  for (const x of [-.318,.318]) {
    for (const z of [-.218,.218]) b.box(x,.185,z,.079,.37,.076,iron)
  }
  b.box(0,.645,0,.72,.73,.54,blue)
  // The arched crown runs across the front mail slot.
  for(let i=0;i<6;i++) {
    const p=pi*i/6, q=p+pi/6
    const a=1.01+.27*Math.sin(p), z=.27*Math.cos(p)
    const c=1.01+.27*Math.sin(q), v=.27*Math.cos(q)
    b.quad([-.36,a,z],[.36,a,z],[.36,c,v],[-.36,c,v],i===3 ? 0x456797 : blue)
    for(const x of [-.36,.36]) b.tri([x,1.01,0],[x,a,z],[x,c,v],blue)
  }
  b.box(0,1.04,-.26,.58,.138,.094,0x162940)
  b.box(0,1.095,-.306,.43,.05,.068,tin)
  b.push(0,0,0,pi)
  label(b,0,1.026,.314,.446,.034,ink)
  label(b,.245,.986,.314,.039,.027,tin)
  b.pop()
  for(const side of [-1,1]){
    b.push(0,0,0,side*pi/2)
    label(b,0,.885,.368,.244,.159,0xddc7ad)
    b.tri([-.116,.966,.377],[0,.854,.377],[.116,.966,.377],0x823148)
    b.tri([-.116,.969,.385],[0,.876,.385],[.116,.969,.385],0xe1d1c1)
    label(b,0,.773,.371,.247,.021,0xb5574c)
    b.pop()
  }
  for(const angle of [0,pi]){
    b.push(0,0,0,angle)
    label(b,0,.319,.28,.706,.042,0x16294c)
    b.tri([-.347,.983,.281],[.178,.98,.281],[-.342,.958,.281],0x7489a8)
    print(b,0,.671,.283,.245,.237,'mail')
    b.pop()
  }
}

function collection(b,random) {
  // Bundled cartons and tied black bags set out for pickup.
  for(let i=0;i<3;i++) {
    const r=.31+random()*.082, h=.23+random()*.16
    const x=i*.485-.36, z=(i===1 ? .14 : -.068)
    b.sphere(x,h,z,r,h+.045,r*.91,i===1 ? 0x393448 : 0x282739,6,3)
    b.rod([x,h*2,z],[x+.063,h*2+.172,z-.025],.034,0x484557,5,.088,false)
  }
  b.push(-.8,0,-.01,-.18)
  for(let j=0;j<3;j++){
    b.box(0,.09+.146*j,0,.55,.139,.61,j===1?0xa27153:0xc29069,j*.09)
  }
  lid(b,.052,.46,0,.067,.61,0x66525a)
  label(b,.052,.224,.324,.067,.43,0x66525a)
  b.pop()
}

function bike(b,body) {
  const frame=paint(body)
  const bar=(a,c,r,style=frame) => b.rod(a,c,r,style,5,r,false)
  // A locked-up step-through with its mismatched spare rim.
  for(const x of [-.36,.36])bar([x,0,-.133],[x,.878,-.133],.036,pewter)
  bar([-.384,.848,-.133],[.384,.848,-.133],.036,pewter)
  for(const x of [-.564,.564]){
    const p=(i,r,z=0)=>[x+r*Math.sin(i*pi/9),.354+r*Math.cos(i*pi/9),z]
    for(let i=0;i<18;i++){
      b.quad(p(i,.356),p(i+1,.356),p(i+1,.301),p(i,.301),ink)
      b.quad(p(i,.334,-.039),p(i+1,.334,-.039),p(i+1,.334,.039),p(i,.334,.039),x<0?iron:pewter)
      if(i%3!==1)b.tri(p(i,.316),p(i+.12,.316),p(i+.42,0,i%2 ? .025 : -.021),pewter)
      if(x<0 && (i>=14 || i<3)){
        b.quad(p(i,.389,-.058),p(i,.389,.058),p(i+1,.389,.058),p(i+1,.389,-.058),frame)
      }
    }
    b.rod([x,.354,-.046],[x,.354,.046],.036,iron,5)
    b.quad(p(2.9,.237),p(3.18,.237),p(3.18,.169),p(2.9,.169),paint(0xdc8243,-.54))
  }
  const axle=[-.076,.321,.029], fork=[.433,.782,.012], saddle=[-.182,.813,.014]
  bar([-.564,.354,0],saddle,.026)
  bar([-.564,.354,0],axle,.029,iron)
  bar(axle,saddle,.037)
  bar(axle,fork,.044)
  bar([.564,.354,0],[.381,1.039,0],.031)
  bar([-.149,.611,0],fork,.026)
  bar(saddle,[-.21,.942,0],.029,tin)
  b.rod([.381,1.022,-.24],[.381,1.022,.261],.033,iron,6)
  bar([.381,1.022,-.094],[.381,1.022,.094],.037,tin)
  // The brake cable hangs forward of the fork.
  const cord=[[.38,1.024,-.181],[.515,.97,-.082],[.54,.845,-.043],[.466,.735,-.013]]
  for(let i=1;i<cord.length;i++){
    const [x,y,z]=cord[i-1], [u,v,w]=cord[i]
    b.quad([x,y,z],[u,v,w],[u+.011,v-.008,w],[x+.011,y-.008,z],ink)
  }
  b.rod([-.302,.947,0],[-.105,.94,0],.086,ink,6,.035)
  b.box(-.327,.921,0,.028,.047,.069,paint(0xe1604c,-.657))
  b.rod([-.076,.321,-.061],[-.076,.321,.084],.095,pewter,7)
  b.quad([-.568,.343,.071],[-.077,.221,.071],[-.077,.241,.071],[-.568,.367,.071],iron)
  bar([-.077,.321,.084],[.047,.181,.114],.022,iron)
  b.box(.047,.181,.165,.086,.043,.124,ink)
  bar([-.392,.81,-.133],[-.318,.81,.042],.022,iron)
  bar([-.318,.81,.042],[-.23,.752,.042],.022,iron)
  bar([-.23,.752,.042],[-.285,.675,-.133],.022,iron)
  bar([-.285,.675,-.133],[-.392,.81,-.133],.022,iron)
}

// Borough maintenance crews use different enamel and trim on the inland
// avenues. The older pots and the theater frames keep some bright brass.
const yards  ={metal:0x485a63,trim:0xdd8e37,pot:0xb25938,frame:0xc56539}
const arcade ={metal:0x416267,trim:0xc49668,pot:0xd5c5a8,frame:0x51917b}
const theater={metal:0x693449,trim:0xefaf56,pot:0xa95a52,frame:0xe9a14d}
const towers ={metal:0x355665,trim:0xb7c4ba,pot:0x537983,frame:0x73ada9}
const houses ={metal:0x426859,trim:0xc1b591,pot:0xdbcca4,frame:0x795982}
const slip   ={metal:0x3b5260,trim:0xda8858,pot:0x744243,frame:0x9f3934,poster:6}
const garden ={metal:0x28686a,trim:0xe5b460,pot:0xc96f51,frame:0x537074,poster:2}
const press  ={metal:0x4d3f59,trim:0xd6a773,pot:0xa55340,frame:0x7b3c4e,poster:7}
const mint   ={metal:0x434652,trim:0xe2ae5a,pot:0xc8b99b,frame:0x4c6e8a,poster:9}
const college={metal:0x355c52,trim:0xecb85c,pot:0x518179,frame:0xca6539,poster:8}
// The core blocks predate the district palettes (district() gives them
// none); their benches keep a plain green and brass of their own.
const coreBench={metal:0x4a5d4f,trim:0xd8b36a}

function district({outer,borough,k,j}) {
  if(!outer)return null
  if(borough){
    if(j<=7)return k<0?slip:garden
    if(k<=-3)return press
    return k>=5?college:mint
  }
  if(j<=3)return k<0?yards:houses
  if(k<=-2)return arcade
  return k>=2?towers:theater
}

function handTruck(b,random){
  const enamel=paint(random()>.5?0xc15d38:0x426566)
  for(const s of [-1,1]){
    const x=s*.274
    b.rod([x,.15,.205],[x+s*.112,.15,.205],.153,ink,8)
    b.rod([x+s*.112,.15,.205],[x+s*.132,.15,.205],.071,pewter,6)
    b.beam([x,.045,.159],[x,1.382,.38],.042,.073,enamel)
    b.beam([x,1.38,.35],[x,1.383,.564],.069,.059,iron)
  }
  b.box(0,1.195,.349,.565,.122,.05,enamel)
  b.box(0,.066,-.072,.789,.046,.556,pewter)
  b.box(0,.363,-.092,.846,.547,.59,{kind:'wood',color:0xbd865b})
  b.box(0,.832,-.055,.728,.392,.52,{kind:'paper',color:0x936553},-.034)
  b.push(0,0,-.055,-.034)
  lid(b,0,1.038,0,.106,.514,0xb3896b)
  lid(b,0,1.044,-.034,.008,.384,0x734849)
  b.tri([-.03,1.049,-.256],[.047,1.049,-.256],[.043,1.049,-.183],0xddbc8c)
  b.pop()
  b.push(0,0,0,pi)
  print(b,0,.353,.399,.412,.214,'freight')
  print(b,.083,.826,.343,.343,.097,random()>.5?'strip2':'strip5')
  label(b,-.006,.975,.346,.106,.103,0xb3896b)
  for(const s of [-1,1]){
    label(b,s*.327,.358,.396,.031,.535,0x6d4c49)
    label(b,s*.271,.836,.345,.026,.401,0xc49e72)
    lid(b,s*.271,1.039,.058,.035,.517,0xc9a171)
  }
  b.pop()
  b.push(-.427,0,-.092,-pi/2)
  print(b,0,.351,.01,.236,.122,'freight')
  b.pop()
}

function planter(b,random,area){
  const r=area===towers ? .48 : .407, h=area===towers ? .548 : .735
  b.rod([0,0,0],[0,h,0],r*.681,{color:area.pot,kind:'ceramic'},10,r,false)
  b.rod([0,h-.112,0],[0,h,0],r,paint(area.metal),10,r*1.063,false)
  b.rod([0,h,0],[0,h+.034,0],r*1.063,paint(area.trim),10,r*.874,false)
  b.rod([0,h+.034,0],[0,h-.019,0],r*.874,0x332533,10,.01,false)
  // A band of hand-painted lozenges follows the facets of the pot.
  for(let i=0;i<10;i++){
    const a=(i+.5)*pi/5
    const face=(u,t)=>[r*((.68+t*.302)*Math.sin(a)+u*Math.cos(a)),h*t,
      r*((.68+t*.302)*Math.cos(a)-u*Math.sin(a))]
    b.quad(face(-.197,.5),face(0,.264),face(.197,.5),face(0,.731),paint(area.metal))
    b.tri(face(-.197,.5),face(0,.264),face(-.236,.498),paint(area.trim))
  }
  // Two folded faces on each leaf catch the sun from opposite directions.
  for(let i=0;i<22;i++){
    const a=i*2.399, spread=.99-i*.031, rise=1.42-spread
    const p=(d,u,t=0)=>[r*(d*Math.sin(a)+t*Math.cos(a)),h+r*u,r*(d*Math.cos(a)-t*Math.sin(a))]
    const tip=p(spread*(1.03+.351*random()),rise*(.78+.54*random()))
    const root=p(.12,-.07), mid=p(spread*.765,rise*.985)
    const style={kind:'leaf',color:[0x456c57,0x28605c,0x5c7b5d,0x497974][i%4]}
    b.quad(root,p(spread*.63,rise*.751,-.203),tip,mid,style)
    b.quad(root,mid,tip,p(spread*.651,rise*.732,.219),{...style,ao:.72})
    if(i%3===0)b.tri(root,mid,p(spread*.73,rise*.94,.053),0x92a565)
  }
  if(area===towers)return
  const petals=area===theater?[0xe99b36,0xf4c052]:area===houses?[0xe7d7bb,0xb89ab1]:[0xcf5a59,0xed8980]
  for(let i=0;i<6;i++){
    const a=i*2.399, x=Math.sin(a)*.211, z=Math.cos(a)*.211, y=h+.385+.192*random()
    b.quad([0,h,0],[x,y,z],[x+.012,y,z+.015],[.014,h,.012],0x427264)
    const bloom=(t,r,d)=>[x+Math.sin(t)*r+d*Math.sin(a), y+d-.644*r*Math.cos(t-a), z+Math.cos(t)*r+d*Math.cos(a)]
    for(let j=0;j<5;j++){
      const t=a+j*pi*.4
      const base=bloom(t,.016,.012), tip=bloom(t,.092,.046)
      b.quad(base,bloom(t-.52,.074,.025),tip,bloom(t+.47,.08,.034),petals[j%2])
      b.tri(bloom(t-.51,.08,.032),bloom(t+.5,.08,.04),tip,petals[0])
      b.tri(bloom(t,0,.046),bloom(t,.042,.021),bloom(t+pi*.4,.042,.021),0xfbc15a)
    }
  }
}

function bench(b,random,area,occupied){
  const steel=paint(area.metal)
  const deck=area===towers?[0x96847b,0x806655]:[0xbb7751,0x8f583e]
  for(const x of [-.771,.771]){
    b.box(x,.216,0,.163,.437,.411,steel)
    b.box(x,.076,0,.296,.143,.562,pewter)
    b.beam([x,.339,.124],[x,.946,.34],.076,.083,steel)
  }
  b.box(0,.446,0,2.09,.084,.55,iron)
  for(let i=0;i<4;i++)lid(b,0,.498,-.199+i*.132,2.088,.121,{kind:'wood',color:deck[i%2]})
  b.box(0,.788,.267,2.096,.23,.086,steel)
  label(b,0,.802,.213,2.058,.025,paint(area.trim))
  for(const x of [-.94,.94]){
    b.beam([x,.468,-.136],[x,.715,-.21],.056,.048,steel)
    b.beam([x,.691,-.21],[x,.738,.248],.065,.057,steel)
  }
  if(!occupied)return
  b.push((random()-.5)*1.27,0,-.03,pi+random()*.54-.28)
  // A commuter has left the folded evening edition on the slats.
  b.box(0,.512,0,.325,.022,.262,0xb8b0a7)
  b.quad([-.158,.536,.124],[.158,.536,.124],[.158,.536,-.124],[-.158,.536,-.124],
    {color:0xf2efed,kind:'paper'},b.prints[random()>.5?'news0':'news2'])
  b.tri([.056,.541,-.121],[.156,.589,-.114],[.155,.541,-.029],0xe2cfb1)
  b.pop()
}

function marquee(b,random,area){
  const trim=paint(area.trim)
  b.push(0,0,0,pi)
  for(const side of [-1,1]){
    const x=side*.362
    b.box(x,.814,0,.048,1.625,.069,trim)
    b.box(x,.027,0,.099,.054,.552,iron)
  }
  b.box(0,.873,0,.721,1.24,.102,paint(area.metal))
  const show=area.poster ?? (area===theater ? 4 : 5)
  const header=area===press ? 4 : area===college ? 6 : show===5 ? 3 : 7
  for(const a of [0,pi]){
    b.push(0,0,0,a)
    print(b,0,.872,.069,.646,1.155,'poster'+show,.238)
    print(b,0,1.536,.065,.407,.097,'strip'+header,.324)
    b.pop()
  }
  b.box(0,1.532,0,.657,.141,.094,paint(area.metal))
  b.box(0,1.634,0,.856,.069,.216,trim)
  label(b,0,1.633,.121,.73,.026,paint(0xffcc85,-1.333))
  b.pop()
}

// Two spools on chocks awaiting a pickup. Stray copper strands and
// the two small strips on the rims catch the last of the sun.
function wire(b){
  b.push(0,0,0,pi)
  for(const side of [-1,1]){
    b.push(side*.379,0,-.056*side,side*.102)
    const r=side<0 ? .366 : .265, y=r+.046
    b.box(0,.039,0,r*2.078,.078,.583,0x896757)
    b.rod([0,y,-.214],[0,y,.214],r*.742,paint(0xa95439),10,r*.742,false)
    for(const z of [-.224,.224]){
      b.rod([0,y,z-.023],[0,y,z+.023],r,{color:0xc1946c,kind:'wood'},12)
      b.rod([0,y,z-.044],[0,y,z+.044],r*.185,iron,6)
    }
    for(let i=0;i<4;i++){
      const z=-.145+i*.094
      b.rod([0,y,z],[0,y,z+.017],r*.767,i%2?0x813b2b:0xd1814e,10,r*.767,false)
    }
    print(b,0,y+r*.49,.261,r*1.227,r*.396,'wire')
    print(b,0,y-r*.457,.261,r*1.183,r*.171,'dock')
    b.pop()
  }
  b.quad([-.36,.116,.067],[.39,.24,.132],[.383,.253,.135],[-.36,.129,.067],0xce7448)
  b.pop()
}

function swap(b,random,area){
  // A weatherproof neighborhood book exchange with a little stack of
  // magazines and the corner of a bookmark peeking out of the top one.
  const body=paint(area.frame), lip=paint(area.trim)
  b.push(0,0,0,pi)
  b.box(0,.052,0,.424,.104,.389,iron)
  b.box(0,.369,0,.141,.737,.129,paint(area.metal))
  b.box(0,1.079,-.106,.807,.758,.135,body)
  b.box(0,.738,0,.842,.095,.424,body)
  b.box(0,1.123,0,.807,.048,.391,lip)
  b.box(0,1.458,0,.841,.065,.393,body)
  for(const s of [-1,1]){
    b.box(.38*s,1.102,.022,.056,.731,.383,body)
    b.beam([0,1.684,0],[s*.477,1.435,0],.055,.564,paint(area.metal),[0,0,1])
    for(const z of [-.178,.187]){
      b.tri([0,1.687,z],[0,1.435,z],[s*.438,1.435,z],body)
    }
  }
  b.box(0,.728,.204,.526,.2,.031,lip)
  print(b,0,.728,.23,.502,.179,'books')
  const spines=[0x56848b,0xc17958,0xae4741,0x475a86,0xd1ae77,0x773948]
  for(let shelf=0;shelf<2;shelf++){
    const h=shelf?1.151:.788, n=shelf?7:4
    for(let i=0;i<n;i++){
      const x=-.297+.092*i,t=.185+random()*.081,z=.138+.039*random()
      const color=spines[(i+2*shelf)%spines.length]
      b.box(x,h+t/2,z-.109,.086,t,.212,color)
      label(b,x,h+t*.71,z,.062,.018,0xecd3ac)
      label(b,x,h+.037,z,.04,.011,0xc99c75)
    }
  }
  for(let i=0;i<4;i++)b.box(.192,.819+.059*i,.079,.245,.054,.199,spines[i+2],i*.058)
  b.tri([.164,1.028,.113],[.182,.965,.212],[.212,1.028,.113],0xde5651)
  print(b,.188,.955,.201,.219,.089,'flyer')
  b.box(.328,1.09,.216,.055,.14,.048,tin)
  for(const y of [.915,1.306])b.box(-.384,y,.217,.038,.084,.028,tin)
  b.tri([-.324,1.402,.228],[-.025,1.402,.228],[-.324,1.321,.228],0xb4b9ac)
  b.push(0,0,0,pi)
  print(b,0,1.091,.191,.364,.647,'poster'+area.poster)
  b.pop()
  b.pop()
}

function clockPost(b,random,area){
  const enamel=paint(area.metal), brass=paint(area.trim)
  b.rod([0,0,0],[0,.53,0],.226,enamel,8,.156)
  b.rod([0,.496,0],[0,.58,0],.183,brass,8,.141)
  b.rod([0,.57,0],[0,2.344,0],.126,enamel,8,.082,false)
  for(const h of [.713,2.05,2.139])b.box(0,h,0,.219,.039,.215,brass)
  b.box(0,2.269,0,.248,.184,.281,enamel)
  b.push(0,2.761,0,pi/2)
  b.box(0,0,0,.831,.995,.274,enamel)
  b.box(0,0,0,.985,.81,.255,enamel)
  b.box(0,.528,0,.541,.075,.286,brass)
  b.box(0,.596,0,.295,.071,.231,enamel)
  b.rod([0,.618,0],[0,.82,0],.075,brass,6,.019)
  for(const s of [-1,1]){
    b.box(s*.447,0,0,.052,.813,.282,brass)
    b.box(s*.518,0,0,.061,.632,.219,enamel)
    b.push(0,0,0,s<0?pi:0)
    print(b,0,0,.151,.823,.823,'dial',-.92)
    label(b,0,.44,.149,.677,.028,brass)
    label(b,0,-.44,.149,.677,.028,brass)
    b.pop()
  }
  b.pop()
}

function bouquets(b,random,area){
  // The buckets stand in an upturned crate, with each bunch in a
  // cone of newspaper. Petals are cut flat on the diagonal, like collage.
  b.push(0,0,0,pi)
  const cedar={color:0xa66842,kind:'wood'}
  for(const x of [-.585,.585])b.box(x,.168,0,.051,.336,.482,cedar)
  for(const z of [-.216,.216]){
    for(let i=0;i<3;i++)b.box(0,.062+.115*i,z,1.16,.09,.042,cedar)
  }
  b.box(0,.332,0,1.169,.049,.465,cedar)
  print(b,-.042,.188,.257,.567,.201,'flowers')
  for(let i=-1;i<=1;i++){
    const x=i*.391,h=.625+(1-Math.abs(i))*.169
    b.rod([x,.362,0],[x,h,0],.118,paint(area.metal),8,.17,false)
    b.rod([x,h-.038,0],[x,h,0],.171,tin,8,.189,false)
    b.rod([x,h-.044,0],[x,h+.158,0],.069,0xe4c6a1,7,.192,false)
    b.tri([x-.16,h+.207,.149],[x+.066,h,.1],[x+.031,h+.165,.206],0xebd3b1)
    const shade=[0xdd8537,0xa7384c,0xe09786][i+1]
    const petal=[0xf4be4a,0xde6062,0xfad9c9][i+1]
    for(let j=0;j<6;j++){
      const a=j*1.257+i,r=j===5 ? .016 : .138
      const X=x+r*Math.sin(a),Z=r*Math.cos(a),y=h+.169+.116*random()+(j===5 ? .111 : 0)
      b.tri([x,h,0],[X*1.49-x*.49,y+.039,Z*1.45],[X+.061,y-.063,Z+.046],0x386556)
      b.tri([x-.026,h,0],[X+.016,y,Z+.011],[X-.016,y,Z-.011],0x41634f)
      const p=(t,u,d)=>[X+Math.sin(t)*u,y+d-.63*u*Math.cos(t-a),Z+Math.cos(t)*u]
      for(let k=0;k<5;k++){
        const t=a+k*1.257
        b.quad(p(t,.006,-.041),p(t-.64,.072,0),p(t,.084,.033),p(t+.65,.076,.003),k%2?shade:petal)
        b.tri(p(t-.7,.04,.002),p(t,.051,.052),p(t+.7,.041,.017),k===3?0xffd17a:petal)
      }
      b.tri(p(a,.027,.049),p(a+2.09,.029,.043),p(a-2.09,.035,.049),0xf1a340)
    }
  }
  b.pop()
}

function prints(b,random,area){
  const trim=paint(area.frame)
  b.push(0,0,0,pi)
  for(const x of [-.408,.408]){
    b.box(x,.744,0,.038,1.488,.064,trim)
    b.box(x,.047,0,.079,.094,.538,iron)
  }
  b.box(0,.872,-.035,.789,1.108,.085,paint(area.metal))
  // Two broad wire pockets. Leave one gap in the lower row.
  for(let row=0;row<2;row++){
    const h=.411+.458*row
    b.box(0,h,.075,.791,.062,.171,tin)
    for(let i=0;i<3;i++){
      if(i===2&&!row)continue
      b.push((i-1)*.242,0,.057,(random()-.5)*.24)
      b.box(0,h+.201,0,.227,.375,.055,0xebd6ab)
      const image=[2,0,7,8,4,6][i+3*row]
      print(b,0,h+.204,.039,.202,.353,'poster'+image)
      b.pop()
    }
    b.box(0,h+.113,.141,.797,.021,.024,pewter)
  }
  b.box(0,1.386,.022,.684,.233,.043,iron)
  print(b,0,1.389,.053,.65,.198,'prints')
  b.push(0,0,0,pi)
  print(b,0,.859,.09,.547,.978,'poster'+area.poster)
  b.pop()
  b.pop()
}

function parasol(b, random, yellow, area) {
  // Slightly scalloped, with a split in the valance at each spoke.
  const fabric=area ? [area.frame,area===towers?0x234366:0xf8d79a]
    : yellow ? [0xeeae37,0x246a76] : [0xcd4a44,0xe8bea4]
  const center=[0,2.615,0]
  b.rod([0,1.05,0],center,.03,pewter,6)
  b.rod(center,[0,2.704,0],.061,tin,6,.034)
  for(let i=0;i<8;i++){
    const a=i*pi/4, c=(i+1)*pi/4
    const r=(angle,y,d)=>[Math.sin(angle)*d,y,Math.cos(angle)*d]
    const p=r(a,2.167,1.016), q=r(c,2.167,1.016)
    const m=r((a+c)/2,2.244,.971)
    const left=r(a+.012,2.048,1.016), right=r(c-.012,2.048,1.016)
    const cloth={ color:fabric[i%2], kind:'cloth', ao:.85+.15*random() }
    b.tri(center,p,m,cloth)
    b.tri(center,m,q,{...cloth,ao:.91})
    const tail=r((a+c)/2,2.016,.997)
    b.quad(p,left,tail,m,cloth)
    b.quad(q,m,tail,right,cloth)
    // Bleached tips against the darker skirt, with exposed ribs below.
    b.tri(p,m,r(a+.326,2.273,.898),i%2?0xdfb690:0xffce72)
    b.tri([0,2.58,0],p,r(a,2.143,.982),pewter)
    b.quad(r(a,2.123,1.018),r(a,2.093,1.021),r(a+.39,2.061,1.004),r(a+.39,2.09,1.004),i%2?0x948674:0xfed28b)
  }
}

function vendor(b, random, area, yellow) {
  for(const x of [-.635,.638]){
    for(const z of [-.437,.437]){
      const r=x<0 ? .214 : .156
      b.rod([x,r,z-.067],[x,r,z+.067],r,ink,8)
      b.rod([x,r,z-.076],[x,r,z+.076],r*.555,pewter,6)
    }
  }
  b.box(0,.588,0,1.741,.684,.85,pewter)
  b.box(0,.971,0,1.824,.133,.955,tin)
  b.box(0,.755,0,1.75,.11,.872,yellow ? 0xd69b34 : 0xa13b3b)
  for(const angle of [0,pi]){
    b.push(0,0,0,angle)
    print(b,0,.548,.442,1.305,.29,'menu'+Number(yellow))
    label(b,0,.87,.439,1.713,.025,0xc9bcad)
    label(b,0,.357,.439,1.68,.03,0x3c3d50)
    b.pop()
  }
  b.box(-.456,1.248,-.032,.793,.451,.6,iron)
  print(b,-.453,1.245,.28,.71,.355,'stock'+Number(yellow),.493)
  b.tri([-.758,1.403,.291],[-.728,1.403,.291],[-.807,1.332,.291],0xe3c39e)
  b.push(0,0,0,pi)
  print(b,.453,1.245,.346,.71,.355,'stock'+Number(yellow),.368)
  b.pop()
  b.push(-.456,0,-.032,-pi/2)
  print(b,0,1.247,.411,.51,.281,'stock'+Number(yellow),.382)
  b.pop()
  b.box(-.453,1.471,-.032,.866,.053,.669,tin)
  b.box(-.451,1.483,.289,.775,.066,.052,paint(0xffd69a,-1.18))
  for(let i=0;i<4;i++)lid(b,-.694+.044*i,1.507,0,.019,.211,iron)
  b.box(.622,1.094,.159,.385,.13,.31,iron)
  for(let j=0;j<3;j++){
    const x=.5+.116*j
    const color=[0xd68b31,0xa53b38,0xc1b79c][j]
    b.rod([x,1.15,.175],[x,1.387,.175],.053,color,5,.041)
    b.rod([x,1.38,.175],[x,1.443,.175],.029,0xecbb96,5,.007,false)
  }
  b.push(.115,0,-.086,.222)
  parasol(b,random,yellow,area)
  b.pop()
}

function busSign(b) {
  b.rod([0,0,0],[0,3.53,0],.052,pewter,6,.043)
  b.box(0,1.589,0,.24,.347,.12,0x2a426b)
  b.rod([0,3.162,-.045],[0,3.162,.045],.355,paint(0x335da4),16)
  // Route board and two-tone front of the bus.
  b.box(0,2.516,0,.542,.493,.076,0x384976)
  for(const angle of [0,pi]){
    b.push(0,0,0,angle)
    print(b,0,1.589,.078,.19,.29,'poster3')
    label(b,0,3.16,.059,.365,.267,paint(0xdadfce,.205))
    label(b,0,3.196,.071,.308,.117,0x37599a)
    for(const i of [-1,1]) label(b,i*.125,3.021,.071,.055,.071,0xdadfce)
    b.pop()
  }
}

function stationPrints(b,route,outbound,poster) {
  b.push(-1.881,0,-.019,-pi/2)
  print(b,0,1.28,.083,1.054,1.874,'poster'+poster,.493)
  b.pop()
  for(const angle of [pi/2,-pi/2]){
    b.push(-3.326,0,.678,angle)
    print(b,0,2.597,.056,.511,.284,'route'+route)
    print(b,0,2.359,.056,.511,.178,'strip'+Number(outbound))
    b.pop()
  }
}

function shelter(b,area) {
  const frame=area?paint(area.metal):iron
  b.push(0,0,-.602)
  for(const angle of [0,pi]){
    b.push(0,0,0,angle)
    print(b,0,1.369,.019,3.767,1.985,'reflection',0,'glass')
    b.pop()
  }
  b.box(0,1.453,0,3.778,.042,.076,tin)
  b.box(0,.389,0,3.778,.05,.092,pewter)
  b.pop()
  for(const x of [-1.885,-.626,.626,1.885]){
    b.box(x,1.226,-.596,.084,2.451,.129,frame)
    b.box(x,2.301,0,.084,.086,1.331,tin)
  }
  b.box(.197,.554,-.208,2.855,.103,.444,pewter)
  for(const z of [-.359,-.214,-.071])lid(b,.197,.618,z,2.853,.124,tin)
  label(b,.198,.571,.027,2.814,.018,0xb68e7b)
  for(const x of [-.925,.87]) b.box(x,.283,-.241,.12,.566,.315,iron)
  b.push(-1.881,0,-.019,-pi/2)
  b.box(0,1.273,0,1.191,2.049,.132,frame)
  b.box(.418,.166,0,.144,.332,.133,iron)
  b.push(0,0,0,pi)
  print(b,0,1.28,.083,1.054,1.874,'poster3',.338)
  b.pop()
  b.pop()

  // Frosted canopy with bright-cut edges, a few streaks of reflected sky.
  b.box(0,2.391,0,4.356,.118,1.568,tin)
  b.box(0,2.431,.779,4.415,.091,.086,frame)
  if(area)label(b,0,2.434,.834,4.177,.024,paint(area.trim))
  b.box(0,2.329,.761,4.176,.051,.037,paint(0xfed8b5,-.927))
  for(let i=0;i<4;i++){
    const x=(i-1.5)*1.057
    lid(b,x,2.466,0,1.031,1.467,{color:i%2?0x74929d:0x6a8b9b,kind:'glass'})
    b.quad([x-.511,2.479,.395],[x-.511,2.479,.666],[x+.511,2.479,-.336],[x+.511,2.479,-.59],0x9bb2ba)
    if(i===1||i===3) b.tri([x-.27,2.48,.669],[x+.511,2.48,-.11],[x+.511,2.48,-.204],0x9bb2ba)
  }
  lid(b,.28,2.487,.736,3.615,.039,0xf2ceb7)
  b.push(-3.326,0,.678,pi/2)
  busSign(b)
  b.pop()
}

// X within the building face, vignette, optional setback from the wall
// and angle. Leave clear access to doors, the two alleys and the el.
const layouts={
  '1/0/W': [
    [-24.7,plug],[-21.63,litterBin],[-15.97,bike,3.095],
    [-7.18,vendor,2.74,.035],[-4.12,litterBin],
    [1.35,papers],[23.35,mailbox]
  ],
  '-1/0/E': [
    [-24.12,plug],[-21.7,mailbox],[-11.021,litterBin],
    [-9.456,papers],
    [-1.742,bike,2.88],[6.38,collection,3.042],[23.49,litterBin]
  ],
  '0/1/N': [
    [-25.14,litterBin],[-23.037,papers],
    [-2.39,bike,3.102],[6.492,vendor,2.74,-.038],[10.758,litterBin],
    [15.521,mailbox],[23.296,plug]
  ],
  '0/-1/S': [
    [-24.22,plug],[-20.665,litterBin],[-18.643,papers],
    [-4.497,collection,3.108],[6.724,mailbox],[19.79,bike],
    [22.09,litterBin],[23.23,papers]
  ],
  '0/0/S': [[-24.215,plug],[-15.383,mailbox],[-8.152,papers],[9.02,bike],[23.68,litterBin]],
  '0/0/N': [[-22.614,litterBin],[-17.712,collection,3.058],[9.18,bike],[23.707,plug]],
  '0/0/E': [[-21.639,papers],[-9.117,collection,3.101],[7.65,bike],[22.843,plug]],
  '0/0/W': [[-23.391,plug],[-10.023,litterBin],[7.089,mailbox],[22.072,collection,3.074]],

  '-1/-1/E': [[-24.11,papers],[-22.136,litterBin],[-7.316,mailbox]],
  '-1/-1/S': [[-10.32,collection,3.028],[21.71,plug]],
  '-1/0/N': [[-21.62,litterBin],[-18.71,papers]],
  '-1/0/S': [[9.65,collection,3.067],[21.82,litterBin],[23.51,papers]],
  '-1/1/N': [[-24.72,plug],[-15.93,litterBin]],
  '-1/1/E': [[-7.036,bike],[22.35,litterBin],[24.219,papers]],

  '0/-1/W': [[-5.234,litterBin],[10.54,papers],[21.376,plug]],
  '0/-1/E': [[-22.072,plug],[-8.476,litterBin],[6.332,bike]],
  '0/1/W': [[-23.129,plug],[-15.827,mailbox],[8.409,papers]],
  '0/1/E': [[-6.107,collection,3.097],[19.01,mailbox],[22.727,plug]],

  '1/-1/W': [[-4.954,litterBin],[22.067,papers],[24.185,plug]],
  '1/-1/S': [[-23.188,litterBin],[-19.24,papers]],
  '1/0/N': [[14.988,mailbox],[22.795,plug]],
  '1/0/S': [[-22.778,plug],[-8.984,litterBin]],
  '1/1/W': [[-23.112,litterBin],[-16.536,bike],[-3.182,collection,3.078]],
  '1/1/N': [[16.17,litterBin],[22.497,papers]]
}

const stands={
  '-3/2/S':-8.31, '-2/6/W':-7.65,
  '0/4/S':-5.18, '-1/7/E':8.45,
  '2/5/N':-9.14, '4/0/S':-8.22,
  // The docks, park entrances and office crowds each get a lunch stop.
  '-9/-1/N':-9.05, '-6/4/W':4.05, '-10/6/E':-7.2,
  '8/-1/E':9.01, '6/2/N':-4.82, '10/6/W':-5.93,
  '-9/10/S':6.33, '-5/11/E':-3.75, '-6/15/N':8.11,
  '0/9/W':-9.19, '3/12/E':5.83, '0/15/E':-6.92,
  '7/9/S':5.24, '9/12/W':-8.9, '6/14/N':2.77,
  '-11/3/N':7.47, '-8/5/E':-9.7, '-9/7/N':3.28,
  '6/0/S':-4.62, '10/2/W':7.82, '8/4/N':-8.57, '11/7/W':4.8,
  '-10/14/N':-5.41, '-4/9/E':8.13, '-9/15/W':-6.58,
  '1/8/E':5.87, '-2/13/N':-8.67, '3/15/W':5.11,
  '7/16/S':9.01, '10/10/E':-5.03, '11/14/W':-8.78
}

function objects(area){
  if(area===slip)return [wire,handTruck,collection,bike,handTruck,mailbox,collection,bike]
  if(area===garden)return [bouquets,bench,bike,planter,planter,bench,mailbox]
  if(area===press)return [swap,bike,marquee,papers,collection,handTruck,planter]
  if(area===mint)return [clockPost,bench,bench,bike,planter,marquee,collection,planter]
  if(area===college)return [prints,bike,marquee,bench,swap,bike,planter]
  if(area===yards)return [handTruck,handTruck,collection,collection,bike]
  if(area===theater)return [marquee,bike,planter,collection,marquee]
  if(area===towers)return [bench,bench,bike,planter,collection]
  if(area===arcade)return [bike,marquee,planter,bench,collection]
  return [planter,planter,bike,bench,mailbox]
}

function farther(edge, random,area) {
  const spaces=[]
  const blocked=[...edge.lamps,...edge.trees].map(x=>[x,1.12])
  if(edge.shelter)blocked.push([15,6])
  if(edge.cafe)blocked.push([9.5,7])
  if(edge.station)blocked.push([0,14.5])
  function add(x, prop, r, z, angle=0) {
    if(blocked.some(([u,width])=>Math.abs(u-x)<width+r))return false
    spaces.push([x,prop,z,angle])
    blocked.push([x,r+.63])
    return true
  }
  const stand=stands[[edge.k,edge.j,edge.face].join('/')]
  if(stand!==undefined)add(stand,vendor,1.42,2.74)
  const sign=random()>.5 ? 1 : -1
  const end=sign*(22.7+random()*1.8)
  if(random()<.58)add(end,plug,.5)
  else if(random()<.76)add(end,mailbox,.62)
  if(random()<.67)add(-end,litterBin,.59)
  if(random()<(area ? .31 : .42))add(-end+sign*2.28,papers,1.14)
  const x=(random()-.5)*33
  if(area){
    // Delivery runs and boxes of glass near the loading docks. Long
    // pauses between benches and glazed pots on the residential blocks.
    const choice=random()
    if(choice<.74 && stand===undefined){
      const options=objects(area)
      const draw=options[Math.floor(random()*options.length)]
      const radius=draw===planter||draw===handTruck||draw===marquee ? .65 : 1.24
      if(add(x,draw,radius,3.04,(random()-.5)*.12)){
        if(draw===handTruck && random()<.42)add(x-2.65,collection,1.24,3.06)
        if(draw===bench && random()<.45)add(x+2.77,planter,.67,3.08)
        if(draw===wire && random()<.51)add(x+1.99,handTruck,.66,3.09)
        if(draw===swap && random()<.49)add(x-2.63,bench,1.26,3.16)
        if(draw===bouquets && random()<.59)add(x+1.83,planter,.66,3.08)
      }
    }
  }
  else if(random()<.085 && !edge.shelter)add(x,vendor,1.42,2.74)
  else if(random()<.33)add(x,bike,1.174,3.012)
  else if(random()<.48)add(x,collection,1.24,3.062)
  return spaces
}

// A bench on an ordinary pavement, as Manhattan's dresser now places
// them (island/dress/furniture.js: a .25-.45 chance a block side).
// Sunset's were only a district object in farther(), so the core round
// the spawn had none at all and the city carried 152 over 129 km of
// pavement (1.2/km, .065 a face) against Manhattan's 4,206 (5.3/km).
// One more a face at most, commoner in the core, never where a shelter,
// a cafe terrace or a station stair already seats people, and clear of
// the lamps, trees and props standing by the kerb. Its own stream, so
// nothing already placed moves. occupied: [u, halfWidth] of the face's
// layout. Returns the bench's place and the stream that drew it, which
// the model builder goes on drawing from, or null.
export function streetBench(edge,occupied=[]) {
  if(edge.shelter || edge.cafe || edge.station) return null
  const random=rng((Math.imul(edge.k,374761393)^Math.imul(edge.j,668265263)^
    Math.imul(edge.face.charCodeAt(0),2246822519)^0x5eedbeef)|0)
  if(random()>=(edge.outer ? .22 : .4)) return null
  const blocked=[...edge.lamps,...edge.trees].map(x=>[x,2.36])
  for(const [u,half] of occupied) blocked.push([u,half+1.35])
  for(let tries=0;tries<6;tries++){
    const u=(random()*2-1)*20
    if(blocked.some(([x,clear])=>Math.abs(u-x)<clear)) continue
    return {u,v:3.05,angle:(random()-.5)*.1,variant:random()<.33,random}
  }
  return null
}

// Resolve bike and bin paint during placement, so the rest of each
// block keeps the same sequence of seeded decisions.
function enamel(draw,random,area) {
  if(area && draw===bike)return random()<.72 ? area.frame : area.trim
  if(area && draw===litterBin)return area.metal
  if(draw===litterBin)return random()>.33 ? 0x31595a : 0x405765
  if(draw===bike)return random()>.5 ? 0xb95542 : 0x539499
  return 0xffffff
}

function furnish(ctx,edge,catalog,sector,extraCarts) {
  const {x,z,yaw,k,j,face}=edge
  const random=rng(2731+k*727+j*131+face.charCodeAt(0))
  const area=district(edge)
  const layout=layouts[[k,j,face].join('/')] ?? farther(edge,random,area)
  const c=Math.round(Math.cos(yaw)), s=Math.round(Math.sin(yaw))
  const X=(u,v)=>x+c*u+s*v, Z=(u,v)=>z-s*u+c*v
  function box(u,v,w,h,d,y=0) {
    ctx.box(X(u,v),walkY+y+h/2,Z(u,v),c?w:d,h,c?d:w)
  }
  function contact(u,v,w,d) {
    ctx.contact(X(u,v),walkY,Z(u,v),w*.78,d*.82,.53,yaw)
  }

  function place(draw,key,u,v,angle,...args) {
    const model=catalog(draw,key,...args)
    const copy={model,x:X(u,v),z:Z(u,v),yaw:yaw+angle}
    sector.push(copy)
    model.copies.push(copy)
  }
  if(edge.shelter){
    const u=15, v=2.574
    const outbound=face==='E'
    const route=(k+11+Number(outbound))%routes.length
    const poster=edge.borough ? [area.poster,0,1,area.poster,4,5,8][(j+3*k+42)%7]
      : edge.outer ? ((k+j)%2===0?4:5) : (route-2+Number(outbound))%3
    place(shelter,area,u,v,0,area)
    place(stationPrints,route*16+Number(outbound)*8+poster,u,v,0,route,outbound,poster)
    // Let the artist walk into the open side.
    box(u,v-.58,3.86,2.41,.119)
    box(u,v,4.396,.178,1.578,2.274)
    box(u-1.885,v,.152,2.399,1.212)
    box(u+.197,v-.208,2.855,.608,.465)
    box(u-3.326,v+.678,.122,3.52,.122)
    contact(u,v-.196,3.862,1.538)
    contact(u-3.326,v+.678,.47,.42)
  }
  for(const [u,draw,v=3.203,angle=0] of layout){
    let width
    if(draw===plug || draw===mailbox){
      place(draw,0,u,v,angle)
    }else if(draw===bike || draw===litterBin){
      const rgb=enamel(draw,random,area)
      place(draw,rgb,u,v,angle,rgb)
    }else if(draw===papers){
      const n=random()>.53 ? 3 : 2, first=random()<.63 ? 0 : 1
      width=n*.68
      place(draw,n*2+first,u,v,angle,random,n,first)
    }else if(draw===collection||draw===handTruck){
      const variation=(k+2*j+face.charCodeAt(0))%5
      place(draw,variation,u,v,angle,random)
    }else{
      const variant=draw===bench ? random()<.33 : edge.borough ? (j+k)%2===0 : k===0||j===2
      const key=(area?.metal??0)*2+Number((draw===bench||draw===vendor)&&variant)
      place(draw,key,u,v,angle,random,area,variant)
      if(draw===bench && !variant){
        const benches=ctx.benches ??= []
        benches.push([X(u,v),walkY,Z(u,v),yaw+angle+pi,.498])
      }
    }
    if(draw===plug) box(u,v+.049,.51,.94,.48)
    if(draw===litterBin) box(u,v,.696,.934,.696)
    if(draw===bike) box(u,v,1.78,1.035,.363)
    if(draw===mailbox) box(u,v,.704,1.264,.571)
    if(draw===papers) box(u,v,width,1.2,.554)
    if(draw===collection) box(u,v,2.12,.721,.783)
    if(draw===handTruck) box(u,v,.84,1.376,.883)
    if(draw===marquee) box(u,v,.786,1.661,.218)
    if(draw===planter) box(u,v,.826,.934,.826)
    if(draw===wire) box(u,v,1.436,.778,.608)
    if(draw===swap) box(u,v,.849,1.668,.449)
    if(draw===prints) box(u,v,.88,1.498,.364)
    if(draw===bouquets) box(u,v,1.202,.986,.524)
    if(draw===clockPost){
      box(u,v,.326,2.345,.326)
      box(u,v,.319,1.217,1.041,2.279)
    }
    if(draw===bench) {
      box(u,v,2.082,.49,.573)
      box(u,v+.267,2.07,.455,.125,.48)
    }
    if(draw===vendor) {
      const carts=edge.outer ? extraCarts : (ctx.carts ??= [])
      carts.push([X(u,v),walkY,Z(u,v),yaw+angle])
      box(u,v,1.809,1.404,.965)
      box(u+.122,v-.084,.088,.779,.088,1.381)
      box(u+.122,v-.084,1.782,.423,1.78,2.028)
      // A short wisp off the hot case, below the scalloped edge.
      const a=u-.628*Math.cos(angle), d=v+.628*Math.sin(angle)
      const plumes=ctx.plumes ??= []
      plumes.push([X(a,d),walkY+1.509,Z(a,d),.044,.519])
    }
    const wide=draw===vendor || draw===collection || draw===bike || draw===bench
    const w=width ?? (wide ? 1.984 : draw===wire||draw===bouquets ? 1.354 : .863)
    contact(u,v,w,draw===vendor?1.217:.817)
  }
  // The pavement bench (streetBench), unless the layout already seats
  // the face. Same model, colliders and contact as a layout bench, so
  // it can be landed and stood on and walkers keep clear of its
  // footprint; no new sit spot, so the seated crowd and its budget
  // stay as they were.
  if(!layout.some(([,draw])=>draw===bench)){
    const occupied=layout.map(([u,draw])=>[u,
      draw===vendor||draw===collection||draw===bike||draw===handTruck||
      draw===wire||draw===bouquets ? 1 : draw===papers ? .7 : .45])
    const seat=streetBench(edge,occupied)
    if(seat){
      const benchArea=area ?? coreBench
      place(bench,benchArea.metal*2+Number(seat.variant),seat.u,seat.v,seat.angle,
        seat.random,benchArea,seat.variant)
      box(seat.u,seat.v,2.082,.49,.573)
      box(seat.u,seat.v+.267,2.07,.455,.125,.48)
      contact(seat.u,seat.v,1.984,.817)
    }
  }
}

function pack(geometry,blank) {
  // Restore the marked print coordinates. Every unprinted vertex samples
  // a white patch. Store normalized coordinates and paint in whole numbers.
  const coords=geometry.attributes.uv
  const uv=new BufferAttribute(new Uint16Array(coords.count*2),2,true)
  for(let i=0;i<coords.count;i++){
    const u=coords.getX(i)
    if(u<0)uv.setXY(i,-u,coords.getY(i))
    else uv.setXY(i,.758,blank)
  }
  geometry.setAttribute('uv',uv)
  const source=geometry.attributes.color.array
  const colors=new Uint8Array(source.length)
  for(let i=0;i<source.length;i++)colors[i]=Math.round(255*source[i])
  geometry.setAttribute('color',new BufferAttribute(colors,3,true))
}

// Build each variation once. A cached variation still advances the
// block's random stream so that later objects keep their placement.
function models({uv,blank}){
  const variants=new Map(), all=[]
  function get(draw,key,...args) {
    if(!variants.has(draw))variants.set(draw,new Map())
    const library=variants.get(draw)
    let model=library.get(key)
    if(model){
      for(let i=0;i<model.samples;i++)args[0]()
      return model
    }
    let samples=0
    const b=new Batch()
    b.prints=uv
    if(typeof args[0]==='function'){
      const random=args[0]
      args[0]=()=>{samples++; return random()}
    }
    draw(b,...args)
    const geometry=b.geometry()
    pack(geometry,blank)
    model={draw,geometry,copies:[],samples,vertices:geometry.attributes.position.count,
      radius:draw===shelter||draw===stationPrints ? 4.63 : draw===clockPost ? 2.59 : draw===vendor ? 2.2 : 1.6}
    all.push(model)
    library.set(key,model)
    return model
  }
  return {get,all}
}

// Footprints for the citywide depth texture. A texel is roughly half
// a metre across, so the smaller ridges and wires vanish at that scale.
function outline(draw,geometry){
  const b=new Batch()
  if(draw===shelter){
    b.box(0,2.383,0,4.36,.161,1.57)
    b.box(0,1.41,-.596,3.81,2.087,.079)
    b.box(-1.881,1.276,0,.132,2.15,1.19)
    b.box(.197,.551,-.214,2.86,.158,.444)
  }else if(draw===vendor){
    b.box(0,.664,0,1.777,.814,.905)
    b.rod([.115,2.109,-.086],[.115,2.617,-.086],1.015,ink,8,0,false)
  }else if(draw===clockPost){
    b.box(0,1.143,0,.207,2.286,.207)
    b.box(0,2.742,0,.26,1.016,.952)
  }else if(draw===bench){
    b.box(0,.435,0,2.083,.118,.541)
    b.box(0,.789,.268,2.075,.241,.105)
  }else if(draw===papers){
    geometry.computeBoundingBox()
    const width=geometry.boundingBox.max.x-geometry.boundingBox.min.x
    b.box(0,.836,0,width,.63,.546)
    b.box(0,.287,0,width*.765,.553,.266)
  }else if(draw===bike){
    b.box(0,.627,0,1.628,.089,.107)
    b.box(.453,.491,0,.098,.989,.109)
    b.box(-.329,.432,0,.094,.865,.099)
  }else if(draw===plug)b.rod([0,0,0],[0,.889,0],.192,ink,5,.149,false)
  else if(draw===litterBin)b.rod([0,0,0],[0,.913,0],.298,ink,6,.362,false)
  else if(draw===planter)b.rod([0,0,0],[0,.966,0],.322,ink,6,.413,false)
  else if(draw===mailbox)b.box(0,.749,0,.721,1.049,.54)
  else if(draw===collection)b.box(0,.301,0,1.967,.607,.608)
  else if(draw===wire)b.box(0,.298,0,1.319,.594,.532)
  else if(draw===bouquets)b.box(0,.434,0,1.13,.875,.449)
  else if(draw===handTruck)b.box(0,.528,0,.791,1.045,.543)
  else if(draw===swap)b.box(0,1.121,0,.81,.845,.421)
  else b.box(0,.894,0,.792,1.262,.121)
  return b.geometry()
}

// Both sun passes see the entire city. Keep full-resolution profiles
// around the starting roofs for the much finer inset shadow map.
function cast(ctx,all,material){
  const shadows=new Group(), matrix=new Matrix4()
  shadows.name='Street furniture shadows'
  const local=new Map(), city=new Map()
  for(const {draw,geometry,copies} of all){
    if(draw===stationPrints)continue
    const key=draw===papers||draw===planter ? geometry.index.count : draw
    for(const copy of copies){
      const near=(copy.x-12)**2+(copy.z+2)**2<94**2
      const library=near?local:city
      let shape=library.get(key)
      if(!shape){
        const source=near?geometry:outline(draw,geometry)
        const depth=new BufferGeometry()
        depth.setAttribute('position',source.attributes.position)
        depth.setIndex(source.index)
        shape={depth,placements:[]}
        library.set(key,shape)
      }
      shape.placements.push(copy)
    }
  }
  for(const {depth,placements} of [...local.values(),...city.values()]){
    const mesh=new InstancedMesh(depth,material,placements.length)
    mesh.castShadow=true
    for(let i=0;i<placements.length;i++){
      const {x,z,yaw}=placements[i]
      mesh.setMatrixAt(i,matrix.makeRotationY(yaw).setPosition(x,walkY,z))
    }
    shadows.add(mesh)
  }
  for(const model of all)model.copies=null
  ctx.scene.add(shadows)
  return shadows
}

// A bounded cache of world-space vertices for nearby props. Walking
// past a newsstand changes only its indices until we recycle the cache.
function cache(ctx,material) {
  const geometry=new BufferGeometry()
  const capacity=ctx.low?32768:53248
  const field=(name,ArrayType,n,normalized=false)=>{
    const attr=new BufferAttribute(new ArrayType(capacity*n),n,normalized)
    attr.setUsage(DynamicDrawUsage)
    geometry.setAttribute(name,attr)
    return attr.array
  }
  const p=field('position',Float32Array,3), normal=field('normal',Int16Array,3,true)
  const color=field('color',Uint8Array,3,true), uv=field('uv',Uint16Array,2,true)
  const surface=field('surface',Float32Array,3)
  const index=new BufferAttribute(new Uint16Array(capacity*3),1).setUsage(DynamicDrawUsage)
  geometry.setIndex(index)
  geometry.boundingSphere=new Sphere(new Vector3(),2400)
  const mesh=new Mesh(geometry,material)
  mesh.frustumCulled=mesh.visible=false
  mesh.name='Brooklyn sidewalks'
  mesh.userData.dynamic=true
  ctx.scene.add(mesh)

  let tail=0, stamp={}
  function store(copy){
    const {x,z,yaw,model}=copy
    const source=model.geometry.attributes
    const a=source.position.array, n=source.normal.array
    const c=Math.cos(yaw), s=Math.sin(yaw)
    copy.stamp=stamp
    copy.start=tail
    for(let i=0,j=tail*3;i<a.length;i+=3,j+=3){
      p[j]=x+c*a[i]+s*a[i+2]
      p[j+1]=walkY+a[i+1]
      p[j+2]=z+c*a[i+2]-s*a[i]
      normal[j]=c*n[i]+s*n[i+2]
      normal[j+1]=n[i+1]
      normal[j+2]=c*n[i+2]-s*n[i]
    }
    color.set(source.color.array,tail*3)
    surface.set(source.surface.array,tail*3)
    uv.set(source.uv.array,tail*2)
    tail+=model.vertices
  }
  function draw(visible,start,end){
    let added=0
    for(let i=start;i<end;i++){
      const copy=visible[i]
      if(copy.stamp!==stamp)added+=copy.model.vertices
    }
    if(tail+added>capacity){
      tail=0
      stamp={}
    }
    const from=tail
    let count=0
    for(let i=start;i<end;i++){
      const copy=visible[i]
      if(copy.stamp!==stamp)store(copy)
      const src=copy.model.geometry.index.array, base=copy.start
      for(let j=0;j<src.length;j++)index.array[count++]=base+src[j]
    }
    mesh.visible=count>0
    if(!count)return
    if(from!==tail)for(const attr of Object.values(geometry.attributes)){
      attr.addUpdateRange(from*attr.itemSize,(tail-from)*attr.itemSize)
      attr.needsUpdate=true
    }
    geometry.setDrawRange(0,count)
    index.clearUpdateRanges()
    index.addUpdateRange(0,count)
    index.needsUpdate=true
  }
  return {capacity,draw}
}

export function walk(ctx,edges){
  const page=printPage(ctx.low,ctx.borough)
  const library=models(page), extraCarts=[]
  const blocks=new Map()
  const ordered=edges.slice().sort((a,b)=>Number(a.borough)-Number(b.borough)||a.j-b.j||a.x-b.x)
  for(const edge of ordered){
    const id=edge.j*64+edge.k
    if(!blocks.has(id))blocks.set(id,[])
    furnish(ctx,edge,library.get,blocks.get(id),extraCarts)
  }
  if(extraCarts.length)(ctx.carts ??= []).push(...extraCarts)
  // Over the final few metres dissolve the little shapes into the
  // printed grain. Leave enough margin for the end of a shelter canopy.
  const range=ctx.low ? 99 : 131
  const material=ctx.material({map:page.map,alphaTest:0,finish:`
    float rimDistance=max(54.,${range}.0-.196*abs(cameraPosition.y-(${walkY})));
    float gap=rimDistance-length(p.xz-cameraPosition.xz);
    if(gap<22.){
      float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
      if(grain>=smoothstep(4.35,22.,gap)) discard;
    }
  `})
  const shadows=cast(ctx,library.all,material)
  const streams=[cache(ctx,material)]
  const frustum=new Frustum(),clip=new Matrix4(),sphere=new Sphere()
  let previous=[], visible=[]
  ctx.tick((_,dt,camera)=>{
    shadows.visible=false
    const {x,y,z}=camera.position
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    const reach=Math.max(54,range-Math.abs(y-walkY)*.196)
    const left=Math.ceil((x-12-reach-33)/82), right=Math.floor((x-12+reach+33)/82)
    const bottom=Math.ceil((z+2-reach-40)/74), top=Math.floor((z+2+reach+40)/74)
    let changed=false, count=0
    for(let j=bottom;j<=top;j++)for(let k=left;k<=right;k++){
      const block=blocks.get(j*64+k)
      if(!block)continue
      for(const copy of block){
        const dx=x-copy.x,dz=z-copy.z
        if(dx*dx+dz*dz>reach*reach)continue
        sphere.center.set(copy.x,walkY+1.14,copy.z)
        sphere.radius=copy.model.radius
        if(!frustum.intersectsSphere(sphere))continue
        if(previous[count]!==copy)changed=true
        visible[count++]=copy
      }
    }
    if(!changed && previous.length===count)return
    visible.length=count
    // A very wide panorama can exceed one 16-bit index buffer.
    let page=0,start=0,vertices=0
    for(let i=0;i<count;i++){
      const size=visible[i].model.vertices
      if(vertices+size>streams[0].capacity){
        streams[page++].draw(visible,start,i)
        if(!streams[page])streams.push(cache(ctx,material))
        start=i
        vertices=0
      }
      vertices+=size
    }
    streams[page++].draw(visible,start,count)
    while(page<streams.length)streams[page++].draw(visible,0,0)
    const swap=visible
    visible=previous
    previous=swap
  })
  return {uv:page.uv,material}
}
