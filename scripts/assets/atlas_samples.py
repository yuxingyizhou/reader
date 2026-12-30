"""Generate the two Reader atlas review assets in Blender 5.3.
Run from repo root with blender -b -t 4 -P scripts/assets/atlas_samples.py -- [--blockout].
Units below are Three.js (X right, Y up, Z towards the harbour).
"""
from pathlib import Path
from math import pi, sin, cos, atan2, hypot, exp, tau
from random import Random
import sys
import bpy

out = Path(__file__).resolve().parents[2] / 'public' / 'atlas'
source = out.parents[1] / 'art' / 'atlas'
source.mkdir(parents=True, exist_ok=True)
draft = '--blockout' in sys.argv
rng = Random(722)
materials = {}
parts = {}

def material(name, rgb, rough=.8, metal=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    color = tuple((int(rgb[i:i+2],16)/255)**2.2 for i in (0,2,4))+(1,)
    mat.diffuse_color=color
    shader=mat.node_tree.nodes.get('Principled BSDF')
    for slot,val in [('Base Color',color),('Roughness',rough),('Metallic',metal)]:
        shader.inputs[slot].default_value=val
    if name=='Lantern':
        shader.inputs['Emission Color'].default_value=(1,.47,.1,1)
        shader.inputs['Emission Strength'].default_value=.23
    materials[name]=mat

def add(mat,verts,faces):
    v,f=parts.setdefault(mat,([],[]))
    k=len(v)
    v.extend((x,-z,y) for x,y,z in verts)
    f.extend(tuple(i+k for i in face) for face in faces)

def box(mat,x,y,z,w,h,d,pitch=0):
    vertices=[]
    for i in range(8):
        a,b,c=[s*(.5 if i&(1<<j) else -.5) for j,s in enumerate((w,h,d))]
        vertices.append((x+a,y+b*cos(pitch)-c*sin(pitch),z+b*sin(pitch)+c*cos(pitch)))
    add(mat,vertices,[(0,2,3,1),(4,5,7,6),(0,1,5,4),(2,6,7,3),(0,4,6,2),(1,3,7,5)])

def grid(mat,cols,rows,fn):
    verts=[fn(i/cols,j/rows) for j in range(rows+1) for i in range(cols+1)]
    faces=[]
    for j in range(rows):
        for i in range(cols):
            b=j*(cols+1)+i
            faces.append((b,b+cols+1,b+cols+2,b+1))
    add(mat,verts,faces)

def save(name):
    for key,(verts,faces) in parts.items():
        geo=bpy.data.meshes.new(key)
        geo.from_pydata(verts,[],faces)
        if key in ('Meadow','Shingle','Limestone'):
            import bmesh
            bm=bmesh.new()
            bm.from_mesh(geo)
            bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=.00001)
            bm.to_mesh(geo)
            bm.free()
        geo.update()
        if key=='Shingle':
            colors=geo.color_attributes.new(name='Banks',type='BYTE_COLOR',domain='POINT')
            for vertex in geo.vertices:
                x,y,z=vertex.co
                u,w,_=river(-y)
                slope=1-abs(vertex.normal.z)
                grass=smooth((abs(x-u)-w-.012)/.151)*smooth((.978-coast(x,-y))/.115)
                green=.69+.131*sin(5*x+y)*cos(8*y)+.06*sin(x*19+y*8)
                stone=smooth((slope-.142)*2.45)
                wet=1-.49*smooth((.159-z)*8)
                # Local horizon occlusion, independent of the sun direction.
                horizon=sum(max(0,height(x+dx,-y+dz)-z) for dx,dz in [(0,.136),(0,-.136),(.136,0),(-.136,0)])
                wet*=1-.34*smooth(horizon/.62)
                soil=(.67-.55*grass,.58+(.57*green-.58)*grass,.43-.349*grass)
                rock=.46+.067*sin(25*z+6*x+3*y)+.029*sin(39*x+17*y)
                colors.data[vertex.index].color=tuple(wet*(v*(1-stone)+rock*stone) for v in soil)+(1,)
        if key=='Limestone':
            colors=geo.color_attributes.new(name='Weathering',type='BYTE_COLOR',domain='POINT')
            for vertex in geo.vertices:
                x,y,z=vertex.co
                moss=smooth((vertex.normal.z-.29)*1.65)*smooth(z-.18)
                grain=.92+.046*sin(13*x+8*y+z)+.032*cos(25*y+3*z+sin(15*x))
                colors.data[vertex.index].color=(grain-.55*moss,grain-.26*moss,grain-.67*moss,1)
        obj=bpy.data.objects.new(key,geo)
        bpy.context.collection.objects.link(obj)
        geo.materials.append(materials[key])
        if not draft and name in ('academy','library-ship') and key in ('Ashlar','Walnut','Bark','Slab'):
            edge=obj.modifiers.new('Edge highlights','BEVEL')
            edge.width=.006 if name=='academy' else .011
            edge.segments=1
            edge.limit_method='ANGLE'
            edge.angle_limit=.93
            obj.modifiers.new('Weighted bevels','WEIGHTED_NORMAL').keep_sharp=True
        uv=geo.uv_layers.new()
        for poly in geo.polygons:
            poly.use_smooth=key in ('Channel','Shingle','Meadow','Limestone','Leaf','Lime','Pine','Gold','Foam','Bluff','Blush','Rose','Snow')
            axis=max(range(3),key=lambda j:abs(poly.normal[j]))
            for i in poly.loop_indices:
                x,y,z=geo.vertices[geo.loops[i].vertex_index].co
                uv.data[i].uv=((0,0),(1,0),(1,1),(0,1))[i%4] if key=='Bloom' else ((-y,x) if key=='Channel' else ((x if axis!=0 else y),y if axis==2 else z))

    bpy.context.preferences.filepaths.save_version=0
    if draft: name+='-low'
    bpy.ops.wm.save_as_mainfile(filepath=str(source/(name+'.blend')),compress=True)
    bpy.ops.export_scene.gltf(filepath=str(out/(name+'.glb')),export_format='GLB',export_yup=True,export_apply=True,export_vertex_color='ACTIVE',export_all_vertex_colors=False,export_animations=False,export_extras=False)
    print(name, sum(len(f)-2 for v,faces in parts.values() for f in faces), 'triangles')
    parts.clear()
    bpy.ops.wm.read_factory_settings(use_empty=True)

def smooth(x):
    t=max(0,min(1,x))
    return t*t*(3-2*t)

def coast(x,z):
    a=atan2(z/.74,x)
    r=min(4.18,3.48-.52*sin(2*a)+.31*sin(a*3+109*.41)+.3*cos(5*a-109*.41)+.13*sin(8*a+109)+.08*cos(17*a))
    r*=1.34
    if sin(a)>0:
        r+=(min(r,2.32/(.74*sin(a)))-r)*smooth((sin(a)-.54)/.34)
    return hypot(x,z/.74)/r


def river(z):
    x=.068+.32*sin(2.93*z+1.17)-.158*z-.258*smooth((z-1.32)/.55)
    width=.176+.53*exp(-((z-.197)/.487)**2)+.094*cos(z*5.9)+.28*smooth((z-1.81)/.67)
    y=.022+.092*(1-smooth((z-.98)/1.23))
    for top,drop,length in [(-1.62,.236,.266),(-1.11,.59,.331),(-.548,.352,.311),(.79,.089,.166)]:
        y+=drop*(1-smooth((z-top)/length))
    return x,width,y

def height(x,z):
    d=coast(x,z)
    u,w,h=river(z)
    dist=abs(x-u)-w
    # Oblique bedding and folded ridgelines share one continuous watershed.
    a=x+.103*sin(4*z+2*x)+.048*sin(9*z-3*x)
    b=z+.07*sin(6*x+z)
    def ridge(cx,cz,rx,rz,k):
        return k*exp(-(((a-cx+.41*(b-cz))/rx)**2+((b-cz)/rz)**2)**1.51)
    west=ridge(-1.35,-1.08,1.03,.975,1.48)+ridge(-1.99,-.18,.671,1.09,.875)+ridge(-.886,-.416,.433,.657,.91)
    east=ridge(1.143,-1.022,.823,.989,1.255)+ridge(1.54,.047,.794,.546,.814)+ridge(2.43,-.57,.657,1.06,.697)
    relief=west+east+ridge(.012,-1.918,1.49,.571,1.061)
    bed=sin(12*a+4*b)+.42*sin(24*a-3*b)+.32*sin(39*a+6*b)
    crest=relief*(.92+.068*bed)+.098*sin(13*relief+4*x-2*z)*smooth(relief)
    floor=.204+.045*sin(8*x+z)*cos(z*7)+crest
    bank=h+.052+.031*sin(18*x+5*z)
    slope=max(floor,bank-.46*max(dist,0))
    valley=h-.093+.184*smooth((dist+.086)/.183)
    y=valley+(slope-valley)*smooth(dist/.345)
    y=(y+.16)*(1-smooth((d-.756)/.267))-.16
    dock=(1-smooth((abs(x-1.12)-.181)/.237))*smooth((z-1.1)/.618)
    # Cut a sloped bench into the folded west ridge for the promenade.
    t=max(0,min(1,(1.38-z)/1.06))
    path=-1.191-.93*t+.109*sin(t*6)
    ledge=(1-smooth((abs(x-path)-.193)/.212))*smooth((z+.13)/.32)*(1-smooth((z-1.38)/.24))
    grade=.212+.546*t
    y=y*(1-ledge)+grade*ledge
    return y*(1-dock)+dock*(.418-.57*smooth((z-1.76)/.66))

def boardwalk():
    prev=None
    for i in range(39):
        t=i/38
        x=-1.191-.93*t+.109*sin(t*6)
        z=1.38-1.06*t
        y=.284+.546*t
        if prev:
            a,b,c=prev
            rod((a,b,c),(x,y,z),.026,.026,'Bark')
        box('Bark',x,y,z,.326,.041,.064)
        if i%4==0:
            for s in [-1,1]:
                q=x+s*.134
                rod((q,height(q,z)-.051,z),(q,y+.137,z),.018,.015)
                if i:
                    rod((q,y-.037,z),(px+s*.134,py-.037,pz),.019,.019)
                    rod((q,y+.068,z),(px+s*.134,py+.068,pz),.008,.008)
                    rod((q,y+.119,z),(px+s*.134,py+.119,pz),.012,.012)
            px,py,pz=x,y,z
        prev=x,y,z
    if not draft:
        box('Bark',x,y+.129,z-.147,.395,.033,.109)
        for s in [-1,1]:
            box('Bark',x+.142*s,y+.072,z-.147,.046,.114,.092)
            box('Bark',x,1.257,z+.148*s,.675,.04,.058)
            for k in range(15):
                q=x-.354+k*.051
                rod((q,1.415,z),(q,1.225,z+.35*s),.013,.016)
    for j in range(10):box('Bark',x,y+.021,z-.257+j*.052,.65,.046,.049)
    for s in [-1,1]:
        for v in [-1,1]:rod((x+s*.29,height(x+s*.29,z+v*.226)-.14,z+v*.226),(x+s*.29,y+.201,z+v*.226),.025,.021)
        rod((x+s*.29,y+.18,z-.226),(x+s*.29,y+.18,z+.226),.015,.015)
    rod((x-.29,y+.18,z-.226),(x+.29,y+.18,z-.226),.015,.015)


from mathutils import Vector

def rod(a,b,r,t,mat='Bark'):
    axis=(Vector(b)-Vector(a)).normalized()
    u=axis.orthogonal().normalized()
    v=axis.cross(u)
    n=5 if draft else 7
    verts=[Vector(p)+radius*(cos(i*tau/n)*u+sin(i*tau/n)*v) for p,radius in [(a,r),(b,t)] for i in range(n)]
    add(mat,verts,[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]+[tuple(range(n,2*n))])

def forest_palette():
    for key,c in [('Leaf','487e35'),('Pine','1c5235'),('Lime','91ae3c'),('Gold','ce662e'),('Bark','644434')]:
        material(key,c,.908)

def leaves(x,y,z,s,color):
    n,rows=(6,3) if draft or s<.072 else (8,4)
    a=x*32+y*8
    stretch=1+.39*sin(a)
    v=[(x,y+s*.62,z),(x,y-s*.54,z)]
    f=[]
    for j in range(1,rows):
        lat=pi*j/rows
        for i in range(n):
            u=i*tau/n
            r=s*sin(lat)*(1+.21*cos(3*u+a)+.114*sin(2*lat+5*u))
            v.append((x+cos(u)*r*stretch,y+s*(.04+.58*cos(lat)+.14*sin(u+a)),z+sin(u)*r))
    for i in range(n):
        p,q=2+i,2+(i+1)%n
        f.append((0,q,p))
        for j in range(rows-2):
            f.append((p,q,q+n,p+n))
            p+=n
            q+=n
        f.append((1,p,q))
    add(color,v,f)

def tree(x,y,z,h,kind=''):
    lean=.116*cos(x*19+z)*h
    fork=(x+lean,y+h*.437,z)
    rod((x,y-.074,z),fork,h*.056,h*.036)
    for j in range(5):
        a=j*2.4+x
        p=(fork[0]+cos(a)*h*.202,y+h*(.552+.071*j),z+sin(a)*h*.207)
        tip=(p[0]+cos(a+.4)*h*.093,p[1]+.092*h,p[2]+sin(a+.4)*.09*h)
        rod(fork,p,h*.026,h*.016)
        rod(p,tip,h*.017,h*.008)
        color='Gold' if kind=='gold' else ('Pine' if j<2 else 'Leaf') if kind!='willow' else 'Lime'
        if kind=='spring':color=['Rose','Blush','Snow'][int(abs(x*7+z*4)+j//3)%3]
        if kind=='spring' and not draft:
            variant=int(abs(x*21+z*4))%3
            for k in range(6):
                b=k*2.399+x
                r=h*(.106+.029*variant)
                q=(tip[0]+r*cos(b),tip[1]+h*(.082+.067*cos(3*b)-.036*variant),tip[2]+r*sin(b))
                rod(tip,q,h*.009,h*.003)
                leaves(*q,h*(.057+.021*cos(a+b)),color)
                for angle in [b,b+1.57]:
                    add('Bloom',[(q[0]+h*.122*u*cos(angle),q[1]+h*.11*v,q[2]+h*(.122*u*sin(angle)+.039*v)) for u,v in [(-1,-1),(1,-1),(1,1),(-1,1)]],[(0,1,2,3)])
            continue
        leaves(*tip,h*(.187+.059*sin(a)),color)
        if not draft:
            leaves(p[0],p[1]+h*.093,p[2],h*.149,color if j<3 or kind else 'Lime')
        if kind=='willow':
            for k in range(5):
                u=a+k*1.256
                b=(tip[0]+.128*cos(u),tip[1],tip[2]+.128*sin(u))
                rod(b,(b[0]+.024,b[1]-h*(.29+.15*sin(u)),b[2]),.023,.002,'Leaf')
def pebble(cx,cz,rx,rz,h,phase):
    n,l=9,5
    base=height(cx,cz)-.56*h
    verts=[]
    for j in range(l+1):
        t=j/l
        for i in range(n):
            a=i*tau/n
            k=a+.07*t+phase
            radius=.1+sin(t*pi)**.64
            verts.append((cx+rx*(radius*cos(a)+.116*t*sin(phase)),base+h*t*(1+.073*cos(3*k)*(1-t)+.017*sin(7*k)+.073*cos(a+phase)),cz+rz*radius*sin(a)))
    for j in range(l):
        for i in range(n):
            a=j*n+i;b=j*n+(i+1)%n
            add('Limestone',[verts[q] for q in (a,a+n,b+n,b)],[(0,1,2,3)])
    add('Limestone',verts[-n:], [tuple(reversed(range(n)))])


def karst():
    forest_palette()
    material('Shingle','e6d7bb')
    material('Limestone','928b78')
    material('Channel','176b68',.25)
    material('Foam','cbeceb')
    grid('Shingle',100 if draft else 244,78 if draft else 184,lambda u,v: ((u-.5)*11.4,height((u-.5)*11.4,(v-.5)*8.6),(v-.5)*8.6))
    def surface(s,t):
        z=-1.946+4.62*t
        z+=.068*sin(5*z+3*s)*sin(pi*s)
        u,w,h=river(z)
        return u+(2*s-1)*w,h+.012*cos(18*z+8*s)+.008*sin(s*23+z*5)-.09*smooth((z-2.08)/.414),z
    grid('Channel',12 if draft else 22,128 if draft else 205,surface)
    boardwalk()
    material('Bloom','ffc2ce')
    material('DetailFern','578637')
    if not draft:
        for j in range(44):
            z=.18+.043*j
            u,w,_=river(z)
            x=u+(w+.113+.071*sin(7*j))*(1 if j%3 else -1)
            y=height(x,z)
            if y<.055 or y>.48 or abs(height(x+.061,z)-y)>.054:continue
            for k in range(5):
                a=2.4*k+j
                def frond(s,t):
                    r=.131*t
                    b=.021*(s-.5)*sin(pi*t)*(1+.32*sin(7*pi*t))
                    return x+r*cos(a)+b*sin(a), y-.015+.113*t+.037*sin(pi*t),z+r*sin(a)-b*cos(a)
                grid('DetailFern',1,9,frond)
    if not draft:
        image=bpy.data.images.new('Blossom cutout',128,128)
        pixels=[0.,0.,0.,1.]*16384
        seed=Random(305)
        for i in range(92):
            a=2.4*i
            r=53*seed.random()**.5
            for j in range(5):
                cx=int(64+cos(a)*r+3*cos(j*tau/5))
                cy=int(64+sin(a)*r+3*sin(j*tau/5))
                for dx in range(-3,4):
                    for dy in range(-3,4):
                        if dx*dx+dy*dy<=8:pixels[4*((cy+dy)*128+cx+dx)+1]=1.
        image.pixels=pixels
        image.filepath_raw=str(out/'bloom.png')
        image.file_format='PNG'
        image.save()
    for key,c in [('Blush','ffb7cc'),('Rose','e783a5'),('Snow','ffe3e1')]:material(key,c)
    for s in [-1,1]:
        box('Bark',-2.151,1.299,.32+s*.168,.762,.04,.405,s*.5)
        for q in [-1,1]:rod((-2.151+.24*q,.84,.32+s*.18),(-2.151+.24*q,1.282,.32+s*.18),.022,.02)
    for z in [-1.364,-.78,-.233,.95]:
        u,w,h=river(z)
        for j in range(16 if draft else 34):
            x=u+w*rng.uniform(-.85,.85)
            q=rng.uniform(.014,.047)
            leaves(x,h+.009,z+rng.uniform(0,.109),q,'Foam')
    for i in range(818):
        x=rng.uniform(-5.24,5.24)
        z=rng.uniform(-3.55,3.14)
        u,w,_=river(z)
        d=abs(x-u)-w
        y=height(x,z)
        if coast(x,z)>.987 or y<.029 or d<-.047 or (z>1.4 and abs(x-1.12)<.425):continue
        if -.18<z<1.61 and abs(x+2.39-.869*z)<.502:continue
        slope=hypot(height(x+.061,z)-y,height(x,z+.061)-y)/.061
        if d<.102 or y<.112:
            if slope<1.3 and sin(6*x+2*z)<.61:
                r=rng.uniform(.05,.151)
                pebble(x,z,r,r*.841,r*1.18,i)
        elif slope<1.25 and d>.259 and i%3 and (y<.84 or i%5==1):
            tree(x,y,z,rng.uniform(.325,.756)*(.78 if y>.74 else 1),'spring' if z>.56 or sin(x*4+z*3)>.34 else '')
        elif slope<1.95 and d>.088:
            leaves(x,y+.013,z,rng.uniform(.078,.189),'Leaf' if i%3 else 'Pine')
        if not draft and y<.476 and slope<.89:
            for j in range(7):
                a=j*2.4
                rod((x,y-.022,z),(x+.067*sin(a),y+.097+.062*cos(a),z+.064*cos(a)),.015,.001,'Lime' if j%3 else 'Leaf')

def grade(z):
    return .19*smooth((.674-z)/.64)+.611*smooth((-z-1.6)/1.2)

def cottage(x,z,w,d,h,yaw,kind):
    def part(mat,u,y,v,a,b,c,pitch=0):
        start=len(parts.get(mat,([],))[0])
        box(mat,u,y,v,a,b,c,pitch)
        points=parts[mat][0]
        for i in range(start,len(points)):
            X,Z,Y=points[i]
            points[i]=(x+X*cos(yaw)-Z*sin(yaw),-z+X*sin(yaw)+Z*cos(yaw),Y+.421+grade(z))
    stone='Brick' if kind=='press' else 'Paper'
    part(stone,0,h*.5,0,w,h,d)
    part('Brick',0,-.038,0,w+.03,.246,d+.03)
    for side in (-1,1):
        part('Tile',0,h+.105,side*(d+.12)/4,w+.12,.039,(d+.14)*.57,side*.47)
        if not draft:
            for j in range(24):
                part('Tile',w*(j/23-.5),h+.127,side*(d+.12)/4,.012,.012,(d+.14)*.57,side*.47)
        u=w*.5*side
        face=[(x+u*cos(yaw)+v*sin(yaw),.421+grade(z)+h+rise,z-u*sin(yaw)+v*cos(yaw)) for v,rise in [(-d/2,0),(d/2,0),(0,.213)]]
        add(stone,face,[(2,1,0) if side>0 else (0,1,2)])
        part('Walnut',u,.34,0,.025,.258,.234)
        part('Lantern',u*1.012,.34,0,.027,.22,.192)
        part('Walnut',u*1.038,.34,0,.014,.24,.018)
    part('Tile',0,h+.215,0,w+.136,.042,.052)
    for floor in range(2 if h>.83 else 1):
        y=.295+floor*.454
        for j in [-1,0,1]:
            u=w*.302*j
            door=j==0 and not floor
            part('Walnut',u,y-.061*door,d/2+.014,w*.25,.31+.152*door,.041)
            part('Lantern',u,y,d/2+.036,w*.206,.247,.012)
            for k in [-1,0,1]:
                part('Walnut',u+k*w*.066,y,d/2+.048,.012,.258,.016)
            part('Walnut',u,y+.061,d/2+.051,w*.226,.016,.019)
            if not door:part('Ashlar',u,y-.16,d/2+.05,w*.27,.036,.095)
    for u in [-w*.28,0,w*.28]:
        part('Walnut',u,.343,-d*.5-.012,w*.203,.239,.036)
        part('Lantern',u,.343,-d*.5-.034,w*.159,.197,.016)
        part('Walnut',u,.343,-d*.5-.046,.018,.214,.015)
        part('Walnut',u,.368,-d*.5-.046,w*.163,.016,.015)
        part('Ashlar',u,.209,-d*.5-.037,w*.232,.039,.078)
    if kind=='press':
        part('Brick',.27,h+.24,-.09,.121,.48,.128)
        part('Walnut',.27,h+.48,-.09,.148,.039,.15)
        for j in range(3):
            part('Tile',-.32,.14+.077*j,d/2+.145,.245,.052,.146)
            part('Paper',-.32,.17+.077*j,d/2+.145,.214,.016,.124)
    if kind=='stall':
        part('Awning',0,.498,d/2+.165,w+.05,.025,.344,.26)
        for s in [-1,1]:part('Walnut',s*w*.48,.214,d/2+.29,.027,.43,.029)
        part('Walnut',0,.081,d/2+.195,w*.84,.16,.133)
        for i in range(12):part(['Paper','Spine','Ashlar'][i%3],(i-5.5)*w*.065,.193,d/2+.195,.049,.073,.105)

def neighbourhood():
    # Place the original arched shop on the east bank.
    shop()
    for verts,_ in parts.values():
        verts[:]=[(1.12+x*.83,.19+y*.83,.635+z*.83) for x,y,z in verts]
    # Reading hall with two short wings and a colonnaded terrace.
    box('Brick',1.12,.49,-.19,1.27,.243,.765)
    box('Ashlar',0,1.192,-3.16,3.137,.149,1.121)
    cottage(0,-3.308,1.496,.791,1.123,0,'hall')
    for s in [-1,1]:
        cottage(s*1.193,-3.155,.779,.824,.744,-s*.071,'home')
        for j in range(3):
            box('Ashlar',s*(.258+j*.441),1.52,-2.693,.061,.565,.072)
    box('Tile',0,1.818,-2.785,2.489,.039,.406,.12)
    # Extend the risers below the grade and meet the centre path at its tangent.
    for i in range(8):
        top=1.262-.056*i
        box('Ashlar',0,top-.169,-2.567+.068*i,.829,.338,.069)
    forest_palette()
    cottage(-2.721,-.52,.745,.572,.73,.27,'home')
    # Independent outer plots, separated by a pedestrian lane.
    for x,z,s in [(-3.655,-.17,1),(3.619,-.19,-1)]:
        cottage(x,z,.89,.56,.78,s*pi/2,'home')
        cottage(x,z-.965,.748,.54,.56,s*pi/2,'stall')
        for j in range(16):
            t=z-1.33+j*.12
            box('Ashlar',x+s*.432,.416+grade(t),t,.295,.038,.119)
        for j in range(8):
            box('Ashlar',x+s*(.43+j*.116),.416+grade(-1.598),-1.598,.114,.038,.26)
        box('Brick',x,.593+grade(z),z+.583,.598,.362,.05)
        box('Tile',x,.794+grade(z),z+.583,.632,.052,.11)
    for x in [-3.23,3.196]:
        for j in range(6):
            z=.342+j*.166
            box('Brick',x,.387+grade(z),z,.347,.069,.164)
        for sign in [-1,1]:
            box('Paper',x+.35*sign,.548,1.321,.377,.26,.054)
            box('Tile',x+.35*sign,.697,1.321,.394,.046,.114)
        tree(x-.403,.415,.89,.622,'gold')
    cottage(-1.44,-.998,1.09,.706,.974,.04,'press')
    cottage(-2.44,.643,.68,.568,.623,1.42,'stall')
    cottage(-1.68,1.46,1.105,.579,.614,pi-.08,'home')
    cottage(2.342,-.14,.784,.707,.88,-.24,'home')
    cottage(2.04,1.286,.904,.574,.624,-1.87,'stall')
    cottage(.97,-1.262,1.15,.63,.72,.03,'home')
    for x,z,w in [(-1.57,-.51,.91),(1.24,-.786,1.45),(-1.9,1.08,.44),(2.24,.464,.65)]:
        box('Paper',x,.572+grade(z),z,w,.304,.048)
        box('Tile',x,.731+grade(z),z,w+.04,.038,.079)
    for x,z,k,kind in [(-.95,1.47,.589,'willow'),(.31,1.27,.739,'willow'),(2.63,.486,.744,'gold'),(1.939,-.799,.719,''),(.327,-.923,.74,''),(1.49,1.55,.51,'gold')]:
        tree(x,.399+grade(z),z,k,kind)
    for side in [-1,1]:
        for i in range(7):
            z=-2.584+i*.071
            leaves(side*(.506+.038*sin(i)),.459+grade(z),z,.107,'Leaf' if i%3 else 'Lime')
    for i in range(8):
        x,z=-1.94+.139*i,-.375
        box('Walnut',x,.727,z,.139,.204,.122)
        box('Spine' if i%3 else 'Paper',x,.876,z,.122,.102,.094,-.21)
    if not draft:
        # Hand press and flywheel by the print shop, clear of the plaza.
        x,z=-1.78,-.157
        y=.419+grade(z)
        for s in [-1,1]:
            box('Walnut',x+s*.118,y+.155,z,.032,.338,.172)
        for dy in [.088,.231,.311]:box('Tile',x,y+dy,z,.284,.033,.191)
        rod((x,y+.18,z),(x,y+.409,z),.019,.019,'Walnut')
        for i in range(16):
            def rim(a):return x+.116*cos(a),y+.198+.116*sin(a),z+.121
            rod(rim(tau*i/16),rim(tau*(i+1)/16),.011,.011,'Walnut')
            if i%4==0:rod((x,y+.198,z+.121),rim(tau*i/16),.008,.008,'Walnut')
        box('Paper',x,y+.114,z+.057,.18,.012,.186)
    for i in range(16):
        x,z=1.67+rng.random()*.28,-1.24+rng.random()*.42
        h=rng.uniform(.51,.95)
        rod((x,.588,z),(x+.06,.59+h,z),.013,.007,'Pine')
        leaves(x+.05,.59+h,z,.079,'Lime')

def arch(x,y,z,r,mat):
    for i in range(15):
        a=i*pi/15;b=a+pi/15-.011
        verts=[(x+cos(t)*k,y+sin(t)*k,z+dz) for dz in (-.018,.018)
               for t,k in [(a,r),(a,r+.029),(b,r+.029),(b,r)]]
        add(mat,verts,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)])

def shop():
    for key,c in [('Brick','788087'),('Ashlar','e3cfac'),('Tile','374456'),('Walnut','76452b'),
                  ('Awning','386858'),('Lantern','d29756'),('Paper','efdcb0'),('Spine','8c3828')]:
        material(key,c)
    material('Brass','d7a252',.31,.78)
    box('Brick',0,.667,0,1.496,1.38,.883)
    for y,w,h,d in [(.04,1.55,.18,.93),(.676,1.57,.074,.948),(.738,1.54,.029,.91),(1.318,1.584,.081,.956)]:
        box('Ashlar',0,y,0,w,h,d)
    for s in [-1,1]:
        box('Tile',0,1.495,s*.269,1.653,.056,.646,s*.545)
        if not draft:
            for j in range(47):
                box('Tile',j*.035-.805,1.518,s*.282, .016,.022,.657,s*.545)
        for i in range(3 if s==1 else 0):
            box('Ashlar',0,.019+i*.035,.562-.044*i,.694,.044,.053)
        face=[(s*.748,y,z) for y,z in [(1.316,-.45),(1.316,.45),(1.658,0)]]
        add('Brick',face,[(2,1,0) if s>0 else (0,1,2)])
        for j in [-1,1]:
            box('Walnut',s*.754,.994,j*.172,.031,.398,.245)
            box('Lantern',s*.775,.999,j*.172,.013,.332,.21)
            box('Walnut',s*.786,.992,j*.172,.011,.347,.017)
            box('Walnut',s*.785,1.082,j*.172,.011,.017,.21)
    box('Tile',0,1.691,0,1.677,.059,.061)
    for x in [-.667,-.224,.224,.667]:
        box('Ashlar',x,.672,.457,.07,1.232,.079)
        box('Ashlar',x,1.243,.463,.109,.069,.097)
    for x in [-.446,0,.446]:
        box('Walnut',x,.341,.47,.397,.577,.091)
        box('Lantern',x,.367,.519,.334,.411,.018)
        box('Walnut',x,.362,.535,.024,.489,.024)
        box('Walnut',x,.521,.535,.357,.019,.025)
        box('Lantern',x,.93,.453,.296,.315,.033)
        for j in range(12):
            t=pi*j/12
            add('Lantern',[(x,1.084,.471),(x+.148*cos(t),1.084+.148*sin(t),.471),
                            (x+.148*cos(t+pi/12),1.084+.148*sin(t+pi/12),.471)],[(0,1,2)])
        arch(x,1.084,.483,.15,'Ashlar')
        for s in [-1,1]:
            box('Walnut',x+s*.15,.924,.486,.022,.334,.029)
            box('Walnut',x+s*.047,1,.486,.014,.431,.022)
        for y in [.812,.96,1.085]:
            box('Walnut',x,y,.485,.308,.016,.026)
        for j in range(5):
            a=pi*j/4
            verts=[(x+r*cos(a)-t*sin(a),1.085+r*sin(a)+t*cos(a),.486+dz) for dz in [-.01,.01] for r,t in [(0,-.007),(.147,-.007),(.147,.007),(0,.007)]]
            add('Walnut',verts,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)])
    box('Walnut',0,.683,.514,.696,.12,.04)
    box('Brass',0,.683,.536,.669,.105,.011)
    box('Walnut',0,.683,.543,.648,.09,.011)
    for s in [-1,1]:
        x=s*.468
        box('Awning',x,.535,.643,.479,.032,.315,.34)
        box('Awning',x,.465,.788,.483,.068,.023)
        for j in range(3):
            box('Walnut',x,.115+j*.097,.592,.379,.018,.107)
            for k in range(11):
                box(['Paper','Spine','Awning','Ashlar'][rng.randrange(4)],x+(k-5)*.031,.158+.097*j,.615,.026,rng.uniform(.051,.089),.055)
        box('Walnut',x,.098,.762,.405,.227,.036,-.21)
        for j in range(4):
            box('Paper',x+(j-1.5)*.093,.127,.789,.08,.112,.022,-.21)
            box('Spine',x+(j-1.5)*.093,.152,.802,.055,.012,.009,-.21)
        if draft:continue
        for j in range(19):
            for k in range(6):
                box('Brick',s*.749,.104+j*.064,-.362+.13*k+.033*(j%2),.009,.059,.125)


def finishes():
    for key,c in [('Ashlar','eedbb9'),('Slab','bfb39d'),('Tile','b95a32'),('Walnut','573329'),('Bark','492e22'),('Awning','fff0c7'),('Spine','8f3320'),('Lantern','e29e56')]:
        material(key,c)
    material('Brass','d8ab59',.37,.81)
    material('DetailStone','cbb897')
    material('DetailOak','855430')

def cape(a):
    return 5.54+.29*cos(3*a+.6)+.21*sin(5*a)+.13*cos(8*a)

def hill(x,z):
    r=hypot(x,z/.73)/cape(atan2(z/.73,x))
    shoulder=smooth((-z-.5)/1.85)
    slope=.46+shoulder*(.29+.67*exp(-((x-1.67)**2+(z+2.45)**2)/1.39))
    return (slope+.18)*(1-smooth((r-.809)/.208))-.18

def fluted(x,y,z):
    profile=[(.054,.067),(.074,.067),(.083,.054),(.091,.059),(.1,.048),(.124,.046),(.408,.038),(.432,.041),(.44,.049),(.448,.044),(.466,.061),(.48,.062)]
    for (lo,r),(hi,t) in zip(profile,profile[1:]):
        def shaft(u,v):
            a=tau*u
            radius=r+(t-r)*v
            if .1<=lo<.432:radius-=.0038*(1-cos(12*a))
            return x+radius*cos(a),y+lo+(hi-lo)*v,z+radius*sin(a)
        grid('Ashlar',48,1,shaft)

def school():
    finishes()
    forest_palette()
    grid('Bluff',116,90,lambda u,v:((u-.5)*13,hill((u-.5)*13,(v-.5)*9.6),(v-.5)*9.6))
    for j in range(4):
        box('Slab',-.59,.47+.055*j,.856,1.45-j*.145,.066,1.44-j*.142)
    box('Ashlar',-.59,.463,.682,2.602,.061,2.07)
    box('Slab',-1.135,.586,-1.11,3.4,.32,1.05)
    for i in range(6):box('Ashlar',-1.12,.492+.04*i,-.141-i*.079,1.017,.068,.083)
    for j in range(2):
        y=.75+j*.558
        box('Ashlar',-1.135,y,-1.11,3.51,.074,1.14)
        box('Walnut',-1.135,y+.265,-1.33,3.16,.51,.419)
        for i in range(13):
            x=-2.691+i*.26
            if not draft:fluted(x,y,-.694)
            else:rod((x,y,-.694),(x,y+.548,-.694),.049,.037,'Ashlar')
            if i<12:
                box('Lantern',x+.13,y+.238,-1.114,.173,.311,.017)
                if not draft:
                    for k in range(3):
                        box('Walnut',x+.13,y+.107+.093*k,-1.079,.177,.012,.048)
                        for b in range(7):
                            box(['Tile','Spine','DetailOak','Awning'][(i+b+k)%4],x+.061+.023*b,y+.147+.093*k,-1.094,.019,.055+.019*sin(b+i),.02)
        for dy,w in [(.478,1.117),(.512,1.16),(.545,1.19)]:
            box('Ashlar',-1.135,y+dy,-1.11,3.57,.027,w)
    for s in [-1,1]:
        x=-1.135+s*1.743
        add('Ashlar',[(x,1.856,-1.746),(x,1.856,-.474),(x,2.103,-1.11)],[(0,1,2)])
    for s in [-1,1]:box('Tile',-1.135,1.984,-1.11+s*.318,3.67,.078,.695,s*.373)
    if not draft:
        for x in [-1.68,.394]:
            for z in [.35,1.18]:
                box('DetailStone',x,.614,z,.223,.048,.517)
                for k in [-1,1]:box('DetailStone',x,.527,z+k*.17,.169,.14,.062)
        for i in range(17):
            for j in range(4):
                if (i+j)%4:
                    leaves(1.44+.092*i,1.109+.021*sin(i),.27+.144*j,.094,'Leaf' if i%3 else 'Lime')
        for j in range(9):
            r=.544+j*.103
            for k in range(30):
                aisle=k%5==2
                def seat(u,v):
                    a=pi*(k+.01+u*.98)/30
                    radius=r+.103*v
                    return 2.49+radius*cos(a),.553+.074*j-(.036 if aisle and v<.5 else 0),-.374-radius*sin(a)
                grid('Slab' if aisle else 'Ashlar',1,3 if aisle else 1,seat)
                def face(u,v):
                    x,y,z=seat(1-u,0)
                    return x,y-(.137 if j else .12)*v,z
                grid('Slab',1,1,face)
                if j==8:
                    def back(u,v):
                        x,y,z=seat(u,1)
                        return x,y-.81*v,z
                    grid('Slab',1,1,back)
                if k in (0,29):
                    def edge(u,v):
                        x,y,z=seat(int(k>0),u)
                        return x,y-.81*v,z
                    grid('Slab',1,1,edge)
    for j in range(9 if draft else 0):
        r=.544+j*.103
        grid('Ashlar',32,1,lambda u,v:(2.49+(r+v*.11)*cos(u*pi),.553+j*.074,-.374-(r+v*.11)*sin(u*pi)))
        grid('Slab',32,1,lambda u,v:(2.49+r*cos(u*pi),.553+j*.074-.206*v,-.374-r*sin(u*pi)))
    box('Ashlar',2.49,.475,-.25,1.151,.056,.711)
    school_detail()
    reading_court()
    archive()

def archive():
    # Return walls close both galleries. Each floor opens onto the south stoa.
    for floor in range(2):
        y=.75+.558*floor
        for sign in [-1,1]:
            x=-1.135+sign*1.644
            box('Ashlar',x,y+.275,-1.18,.13,.492,.896)
            for j in range(3):
                z=-1.46+j*.262
                box('Walnut',x+sign*.068,y+.275,z,.014,.343,.179)
                box('Lantern',x+sign*.079,y+.275,z,.011,.286,.128)
                box('Ashlar',x+sign*.09,y+.102,z,.071,.036,.221)
                box('Walnut',x+sign*.088,y+.28,z,.012,.021,.142)
        box('Ashlar',-1.135,y+.275,-1.595,3.232,.513,.096)
        for i in range(11):
            x=-2.57+.285*i
            box('Walnut',x,y+.253,-1.65,.199,.348,.03)
            box('Lantern',x,y+.255,-1.67,.149,.291,.018)
            box('Ashlar',x,y+.075,-1.676,.239,.033,.088)
    # Hilltop archive, approached between the library and theatre.
    x,z=-.451,-2.554
    box('Slab',x,.641,z,2.22,.556,1.096)
    box('Ashlar',x,.938,z,2.262,.059,1.153)
    box('Ashlar',x,1.276,z-.145,2.018,.663,.724)
    for j in range(7):
        u=x-.907+.302*j
        rod((u,.956,z+.409),(u,1.606,z+.409),.048,.04,'Ashlar')
        box('Slab',u,1.571,z+.409,.119,.046,.121)
        box('Walnut',u,1.243,z+.229,.179,.521,.032)
        if j!=3:box('Lantern',u,1.301,z+.251,.137,.318,.021)
    box('Ashlar',x,1.623,z,2.296,.084,1.152)
    for s in [-1,1]:
        box('Tile',x,1.771,z+.313*s,2.407,.084,.685,s*.366)
        a=x+1.119*s
        add('Ashlar',[(a,1.668,z-.561),(a,1.668,z+.561),(a,1.862,z)],[(0,1,2)])
    for i in range(11):
        box('Slab',.811,.438+.024*i,-.716-.152*i,.286,.094+.048*i,.153)
    for i in range(4):
        box('Ashlar',.807,.467,-.556+i*.159,.284,.047,.157)
    # Cypress groves leave the sightline from the sea to the bust open.
    for x,z,k in [(-2.9,-1.99,.86),(-2.63,-2.31,.61),(-1.96,-2.49,.83),(.99,-2.447,.61),(3.22,-1.89,.77),(3.73,-1.33,.68),(3.948,.263,.66),(3.691,1.04,.67),(-3.349,1.832,.61),(-2.863,1.927,.51)]:
        tree(x,hill(x,z),z,k)
    for j in range(9):
        x=2.789+.112*j
        box('Slab',x,.466,.008,.111,.044,.24)
    for j in range(8):
        z=.156+.133*j
        box('Ashlar',3.657,.469,z,.277,.051,.13)
    for x,z in [(3.394,1.313),(3.414,-.091)]:
        for s in [-1,1]:box('Slab',x+s*.123,.522,z,.059,.151,.133)
        box('Ashlar',x,.617,z,.391,.043,.147)

def reading_court():
    # West cloister. Keep both doors on the same connecting pavement.
    box('Slab',-3.486,.463,-.071,.914,.399,2.887)
    box('Ashlar',-3.486,.675,-.071,.953,.061,2.923)
    box('Walnut',-3.729,1.011,-.071,.238,.634,2.737)
    for j in range(10):
        z=-1.361+j*.284
        rod((-3.165,.696,z),(-3.165,1.365,z),.044,.038,'Ashlar')
        for y in [.728,1.326]:box('Ashlar',-3.165,y,z,.115,.071,.114)
        if j<9:
            box('Lantern',-3.599,1.04,z+.142,.029,.413,.192)
            for h in [.95,1.109]:box('Walnut',-3.57,h,z+.142,.049,.021,.195)
    box('Ashlar',-3.486,1.38,-.071,1.002,.072,3.01)
    for s in [-1,1]:
        def panel(u,v):
            return -3.486+s*.562*v,1.603-.19*v,-1.623+3.104*u
        grid('Tile',1,1,panel if s<0 else lambda u,v:panel(1-u,v))
        for i in range(53 if not draft else 2):
            u=i/(52 if not draft else 1)
            rod(panel(u,0),panel(u,1),.016,.014,'Tile')
    rod((-3.486,1.608,-1.647),(-3.486,1.608,1.504),.039,.039,'Tile')
    for j in range(5):
        box('Ashlar',-2.985+j*.079,.663-j*.04,-.214,.082,.079,.562)
    for i in range(6):
        box('Ashlar',-2.59+i*.13,.473,-.214,.128,.048,.488)
    # Central garden court and sea terrace.
    for i in range(10):
        box('Slab',-.61,.469,1.701+i*.099,.383,.041,.097)
    for j in range(9):
        box('Ashlar',-.61,.476,2.774+j*.062,1.469,.052,.061)
    for j in range(9):
        x=-1.319+.177*j
        rod((x,.381,3.278),(x,.739,3.278),.026,.023,'Slab')
    box('Ashlar',-.61,.746,3.278,1.509,.042,.066)
    for i in range(5):
        x=1.026+i*.224
        box('Slab',x,.474,-.182,.222,.053,.263)
        if i%2==0:
            rod((x,.292,-.012),(x,.612,-.012),.082,.092,'Slab')
            leaves(x,.653,-.012,.111,'Leaf')


def hull(u,v):
    t=2*u-1
    return (.94+1.07*v+.27*sin(pi*v))*(1-.82*abs(t)**3),-.69+v*(2.13+.71*t*t),t*(6.54+1.36*v)

def vessel():
    finishes()
    for s in [-1,1]:
        for j in range(11):
            def surface(u,v):
                x,y,z=hull(u if s>0 else 1-u,(j+v)/11)
                return s*x,y,z
            grid('Spine' if j==9 else 'Bark' if j%3 else 'Walnut',32,1,surface)
            if not draft and j>2:
                for k in range(32):
                    a,b=surface(k/32,0),surface((k+1)/32,0)
                    rod(a,b,.028,.028,'Walnut')
                    if (k+3*j)%7==0:rod(a,surface(k/32,1),.018,.018,'Walnut')
                    if j in (7,10):rod(a,b,.045,.045,'Brass')
        if not draft:
            x,y,z=hull(.91,.85)
            for j in range(12):
                cx=s*(x+.073)
                cy=y-.077*j
                grid('Brass',10,4,lambda u,v:(cx+.041*cos(tau*u)*(j%2)+.011*cos(tau*v),cy+.063*sin(tau*u)+.011*sin(tau*v),z+.041*cos(tau*u)*(1-j%2)+.011*cos(tau*v)))
            rod((cx,cy+.06,z),(cx,cy-.41,z),.041,.038,'Brass')
            for k in [-1,1]:rod((cx,cy-.41,z),(cx,cy-.21,z+.29*k),.046,.012,'Brass')
    grid('Walnut',4,32,lambda u,v:((2*u-1)*hull(v,1)[0],*hull(v,1)[1:]))
    for z,h,w in [(-4.13,8.3,3.81),(.04,10.14,4.7),(4.34,7.75,3.17)]:
        rod((0,1.41,z),(0,h,z),.124,.078)
        def sail(u,v):
            x=(u-.5)*w*(1-.39*v)
            return x*.774,3.64+(h-4.11)*v+.421*u,z+x*.634+sin(pi*u)*(.43+.064*sin(7*pi*v)**2+.021*sin(u*32))
        if not draft:
            for k in [2,5,8]:
                for i in range(16):rod(sail(k/10,i/16),sail(k/10,(i+1)/16),.009,.009,'DetailOak')
        grid('Awning',10,16,sail)
        for j in range(8):
            for i in range(10):rod(sail(i/10,j/7),sail((i+1)/10,j/7),.034,.034)
    box('Walnut',0,2.492,-5.06,2.49,1.45,2.41)
    box('Bark',0,3.28,-5.06,2.87,.172,2.69)
    if not draft:
        material('Slate','333c43')
        box('Walnut',0,3.956,-5.394,2.17,1.041,1.877)
        for s in [-1,1]:
            for j in range(9):
                z=-6.214+.264*j
                rod((s*1.353,3.352,z),(s*1.353,3.787,z),.026,.026)
            for y in [3.56,3.794]:rod((s*1.353,y,-6.214),(s*1.353,y,-4.1),.033,.033)
            for j in range(6):
                z=-6.144+.303*j
                box('Lantern',s*1.089,4.002,z,.034,.615,.245)
                box('DetailOak',s*1.118,4,z,.039,.637,.023)
                box('Walnut',s*1.116,3.946,z,.038,.039,.272)
            for i in range(19):
                z=-6.577+.132*i
                box('Slate',s*.718,4.574,z,1.493,.132,.13)
                rod((0,4.731,z),(s*1.48,4.603,z),.046,.055,'Slate')
            for j in range(8):
                box('Walnut',s*.936,1.761+.209*j,-2.77-.161*j,.482,.083,.196)
                rod((s*1.182,1.761+.209*j,-2.77-.161*j),(s*1.182,2.187+.209*j,-2.77-.161*j),.021,.021)
            rod((s*1.182,2.187,-2.77),(s*1.182,3.65,-3.897),.033,.033)
    ship_detail()


def school_detail():
    for i in range(0 if draft else 66):
        x=-2.93+.055*i
        for s in [-1,1]:
            rod((x,2.15,-1.11),(x,1.906,-1.11+s*.63),.014,.017,'Tile')
    for j in range(2):
        y=.75+.558*j
        for i in range(13):
            x=-2.691+.26*i
            for dy in [.061,.49]:box('Ashlar',x,y+dy,-.694,.118,.054,.116)
            if i==12:continue
            for dx in [-.053,0,.053]:box('Walnut',x+.13+dx,y+.25,-1.087,.011,.327,.014)
            box('Walnut',x+.13,y+.22,-1.08,.18,.017,.019)
        box('Ashlar',-1.135,y+.531,-1.12,3.45,.066,1.059)
    for i in range(114):
        a=tau*i/114
        x,z=cos(a)*cape(a),sin(a)*cape(a)*.73
        b=tau*(i+1)/114
        q,p=cos(b)*cape(b),sin(b)*cape(b)*.73
        for y,r in ([] if sin(5*a+.3)<.08 else [(.128,.116),(.256,.092),(.338,.055)]):
            rod((x*.931,y,z*.931),(q*.931,y,p*.931),r,r,'Slab' if y<.3 else 'Ashlar')
        if sin(5*a+.3)<.14 or sin(a*11)>.02:leaves(.97*x,.105,.97*z,.123+.1*rng.random(),'Slab')
        if i%2:continue
        x*=.775;z*=.775
        if z<.14 and abs(x)<4.08 or z>0 and abs(x)<1.56:continue
        if x< -2.84 and z<1.755 or x>1.17 and z<1.1:continue
        y=hill(x,z)
        if i%6:
            tree(x,y,z,.34+.36*rng.random())
        else:
            for k in range(6):leaves(x,y+.138*k,z,.159-.017*k,'Pine')
    for j in range(2):
        z=.305+j*.455
        box('Walnut',2.23,1.022,z,1.83,.052,.071)
        for i in range(6):
            x=1.42+.324*i
            rod((x,.46,z),(x,1.025,z),.041,.033,'Ashlar')
            box('Ashlar',x,.99,z,.117,.051,.115)
    for i in range(23):box('Walnut',1.343+i*.081,1.067,.527,.039,.045,.716)
    for i in range(13):
        box('Ashlar',.659+i*.143,.484,.522,.14,.041,.481)
    for i in range(11):
        box('Ashlar',1.125,.49,.56-i*.08,.308,.038,.078)
    for x,z in [(-2.536,.59),(1.516,1.405),(-1.73,1.451)]:
        rod((x,.463,z),(x,.671,z),.049,.028,'Slab')
        rod((x,.645,z),(x,.686,z),.171,.171,'Ashlar')
        for s in [-1,1]:box('Walnut',x+.218*s,.547,z,.089,.169,.254)
        tree(x-.233,.46,z+.246,.72)

    # Paved belvedere follows the front of the cape.
    for j in range(54):
        a=.49+2.15*j/54
        b=.49+2.15*(j+.979)/54
        def walk(u,v):
            ang=a+u*(b-a)
            radius=cape(ang)*(.655+.095*v)
            return radius*cos(ang),.477,.73*radius*sin(ang)
        grid('Ashlar',1,1,walk)
        if j%9==2:
            x,y,z=walk(.5,1)
            rod((x,.437,z),(x,.711,z),.038,.029,'Slab')
            box('Lantern',x,.73,z,.074,.106,.074)
            box('Walnut',x,.79,z,.115,.024,.115)
        if not draft:
            x,y,z=walk(.5,.05)
            if abs(x+.61)>.52 and sin(j*.55)>.16:leaves(x,.498,z,.108,'Leaf')
    box('Ashlar',-.61,.462,1.633,.42,.043,.103)
    for x,z in [(1.76,-2.34),(-2.47,-2.011),(1.087,1.69),(-2.45,1.747)]:
        for j in range(3):
            q=x+.157*j
            y=hill(q,z)
            rod((q,y-.069,z),(q,y+.745,z),.026,.012)
            for i in range(7):leaves(q,y+.148+i*.116,z,.125-.011*i,'Pine')

def ship_detail():
    for side in [-1,1]:
        for i in range(32):
            x,y,z=hull(i/32,1)
            a,b,c=hull((i+1)/32,1)
            for dy,mat in [(-.71,'Awning'),(-.58,'Awning'),(-.24,'Brass'),(.06,'Spine'),(.423,'Walnut')]:
                rod((side*x,y+dy,z),(side*a,b+dy,c),.047,.047,mat)
            rod((side*x,y,z),(side*x,y+.447,z),.041,.041,'Walnut')
            if i%2==0:box('Brass',x*side,y-.353,z,.093,.134,.178)
        for i in range(5):
            box('Lantern',side*1.253,2.611,-5.911+i*.435,.04,.677,.332)
            box('Walnut',side*1.287,2.614,-5.911+i*.435,.043,.064,.359)
        for i in range(12 if draft else 0):
            box('Tile',side*.693,3.495,-6.32+i*.229,1.48,.217,.211)
        for z,h,w in [(-4.13,8.3,3.81),(.04,10.14,4.7),(4.34,7.75,3.17)]:
            rod((0,h,z),(side*1.47,1.801,z+side*1.27),.019,.019,'Walnut')
            for j in range(7):
                v=j/7
                a=side*.5*w*(1-.39*v)
                b=side*.5*w*(1-.39*(v+1/7))
                y=3.64+(h-4.11)*v+.421*(side+1)/2
                rod((a*.774,y,z+a*.634),(b*.774,y+(h-4.11)/7,z+b*.634),.026,.026,'Spine')
    if draft:return
    for z in [-2.21,1.89]:
        box('Walnut',0,1.963,z,.695,1.043,2.432)
        for j in range(3):
            box('Bark',0,1.707+j*.329,z,.871,.051,2.539)
            for k in range(18):
                h=.207+.042*cos(j+k*2.3)
                box(['Spine','Awning','Tile','Walnut','Bark'][(k*7+j)%5],0,1.732+h/2+j*.329,z-1.099+.128*k,.797,h,.107)
                if k%3==0:box('Brass',0,1.794+j*.329,z-1.099+.128*k,.802,.009,.109)
        for side in [-1,1]:
            box('Walnut',side*1.133,1.759,z,.51,.121,.884)
            for d in [-1,1]:
                box('Bark',side*1.133,1.621,z+d*.292,.379,.31,.077)
                box('Spine',side*1.133,1.599,z+d*.663,.36,.32,.295)
    for s in [-1,1]:
        for j in range(3):
            z=4.869+.471*j
            box('Walnut',s*.644,1.932,z,.536,.414,.447)
            for k in [-1,1]:box('Brass',s*.644+k*.184,2.146,z,.039,.027,.438)
    for z in [-7.89,7.89]:box('Spine',0,1.71,z,.725,.88,.137)

bpy.ops.wm.read_factory_settings(use_empty=True)
karst()
save('karst')
neighbourhood()
save('bookshop')
material('Bluff','799552')
school()
save('academy')
vessel()
save('library-ship')
